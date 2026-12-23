"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser, db, visibleSectionIds, audit, type User } from "@/lib/auth";
import { system } from "@/lib/db";
import { teacherSections } from "@/lib/queries";
import { aiLikelihood, closestMatch, markSubmission, readSubmissionFile, styleOf, type StyleProfile } from "@/lib/assignments";
import { queue, dispatch } from "@/lib/notify";

type State = { error?: string; message?: string } | null;
const STAFF = ["teacher", "hod", "principal"] as const;

export async function createAssignment(_: State, f: FormData): Promise<State> {
  const u = await requireUser(...STAFF);
  const [sectionId, subjectId] = String(f.get("target") ?? "").split("|");
  const title = String(f.get("title") ?? "").trim();
  const instructions = String(f.get("instructions") ?? "").trim();
  const modelAnswer = String(f.get("model_answer") ?? "").trim() || null;
  const maxMarks = Number(f.get("max_marks") ?? 10);
  const due = String(f.get("due") ?? "");
  if (!title || instructions.length < 10) return { error: "Give the assignment a title and clear instructions." };
  if (!(maxMarks > 0 && maxMarks <= 200)) return { error: "Maximum marks must be between 1 and 200." };
  if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return { error: "Pick a valid due date." };
  const id = await db(u, async (tx) => {
    const ok = (await teacherSections(u, tx)).some((t) => t.id === sectionId && t.subject_id === subjectId);
    if (!ok) return null;
    const r = await tx.one<{ id: string }>(
      `insert into assignments (institution_id, subject_id, section_id, title, instructions, model_answer, max_marks, due_at, created_by)
       values ($1,$2,$3,$4,$5,$6,$7, case when $8 = '' then null else ($8::date + time '23:59') at time zone 'Asia/Kolkata' end, $9) returning id`,
      [u.institutionId, subjectId, sectionId, title, instructions, modelAnswer, maxMarks, due, u.id]);
    // let the class know in the app
    const students = await tx.q<{ id: string }>("select user_id as id from student_profiles sp join users su on su.id = sp.user_id where sp.section_id = $1 and su.active", [sectionId]);
    for (const s of students)
      await queue(tx, { institutionId: u.institutionId, recipientId: s.id, channel: "app", language: "en", subject: "New assignment", body: `${title}${due ? ` · due ${new Date(due).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : ""}` });
    await audit(u, tx, "assignment.create", { title, sectionId });
    return r!.id;
  });
  if (!id) return { error: "You don't teach that subject in that section." };
  await dispatch(u.institutionId);
  redirect(`/app/assignments/${id}`);
}

export async function setAssignmentStatus(id: string, status: "published" | "closed") {
  const u = await requireUser(...STAFF);
  await db(u, async (tx) => {
    const a = await tx.one<{ section_id: string }>("select section_id from assignments where id = $1", [id]);
    if (!a || !(await visibleSectionIds(u, tx)).includes(a.section_id)) throw new Error("Not your assignment");
    await tx.q("update assignments set status = $2 where id = $1", [id, status]);
    await audit(u, tx, `assignment.${status}`, { id });
  });
  revalidatePath(`/app/assignments/${id}`);
  return { message: status === "closed" ? "Closed: students can no longer submit." : "Re-opened for submissions." };
}

type Asg = { id: string; title: string; instructions: string; model_answer: string | null; max_marks: number; section_id: string; status: string; due_at: string | null; subject: string; grade: string };

/** Marks the work, checks integrity and stores it. Shared by student uploads and teacher scans. */
async function evaluate(u: User, a: Asg, studentId: string, text: string, meta: { source: "typed" | "scan"; filename: string | null; pages: number | null }) {
  // Earlier work by the same student (their own rows: visible under RLS for both roles).
  const prior = await db(u, (tx) =>
    tx.q<{ content: string }>("select content from submissions where student_id = $1 and assignment_id <> $2 order by submitted_at desc limit 5", [studentId, a.id]));
  const profiles = prior.map((p) => styleOf(p.content)).filter((p): p is StyleProfile => p != null);

  // Classmates' answers to the same assignment. A student's session cannot read these, so this
  // one lookup runs unscoped but pinned to this institution and assignment; only the overlap
  // figure is stored, never shown to the student.
  const others = await system((tx) =>
    tx.q<{ id: string; content: string; similarity: number | null }>(
      "select id, content, similarity from submissions where institution_id = $1 and assignment_id = $2 and student_id <> $3", [u.institutionId, a.id, studentId]));

  const [mark, ai] = await Promise.all([
    markSubmission({ title: a.title, instructions: a.instructions, modelAnswer: a.model_answer, maxMarks: Number(a.max_marks), grade: a.grade, subject: a.subject }, text),
    aiLikelihood(text, { grade: a.grade, prior: profiles }),
  ]);
  const match = closestMatch(text, others, `${a.title}\n${a.instructions}`);

  const id = await db(u, async (tx) => {
    const r = await tx.one<{ id: string }>(
      `insert into submissions (institution_id, assignment_id, student_id, content, source, filename, pages, submitted_by, late,
                                auto_marks, auto_feedback, ai_score, ai_level, ai_signals, similarity, similar_to)
       values ($1,$2,$3,$4,$5,$6,$7,$8, coalesce(now() > $9::timestamptz, false), $10,$11,$12,$13,$14,$15,$16)
       on conflict (assignment_id, student_id) do update set
         content = excluded.content, source = excluded.source, filename = excluded.filename, pages = excluded.pages,
         submitted_by = excluded.submitted_by, submitted_at = now(), late = excluded.late,
         auto_marks = excluded.auto_marks, auto_feedback = excluded.auto_feedback, ai_score = excluded.ai_score,
         ai_level = excluded.ai_level, ai_signals = excluded.ai_signals, similarity = excluded.similarity, similar_to = excluded.similar_to,
         marks = null, feedback = null, status = 'submitted', returned_at = null, reviewed_by = null
       returning id`,
      [u.institutionId, a.id, studentId, text, meta.source, meta.filename, meta.pages, u.id, a.due_at,
       mark.marks, mark.feedback, ai.score, ai.level, JSON.stringify(ai.signals),
       match ? Math.round(match.overlap * 1000) / 1000 : null, match && match.overlap >= 0.15 ? match.id : null]);
    await audit(u, tx, "assignment.submit", { assignment: a.id, student: studentId, source: meta.source });
    return r!.id;
  });

  // The matched classmate's record should point back here if this is now their closest match.
  if (match && match.overlap >= 0.15) {
    const other = others.find((o) => o.id === match.id);
    if (other && (other.similarity == null || Number(other.similarity) < match.overlap))
      await system((tx) => tx.q("update submissions set similarity = $3, similar_to = $2 where id = $1 and institution_id = $4",
        [other.id, id, Math.round(match.overlap * 1000) / 1000, u.institutionId]));
  }
  return { id, mark, ai, match };
}

async function textFrom(f: FormData) {
  const file = f.get("file");
  if (file instanceof File && file.size > 0) {
    const r = await readSubmissionFile(file);
    return { text: r.text.trim(), error: r.error, source: "scan" as const, filename: file.name, pages: r.pages };
  }
  return { text: String(f.get("text") ?? "").trim(), source: "typed" as const, filename: null, pages: null, error: undefined };
}

async function loadAssignment(u: User, id: string) {
  return db(u, (tx) => tx.one<Asg>(
    `select a.id, a.title, a.instructions, a.model_answer, a.max_marks, a.section_id, a.status, a.due_at, sub.name as subject, s.grade
     from assignments a join subjects sub on sub.id = a.subject_id join sections s on s.id = a.section_id where a.id = $1`, [id]));
}

/** A student hands in their own work (typed, or a photo / PDF of their answer sheet). */
export async function submitOwnWork(assignmentId: string, _: State, f: FormData): Promise<State> {
  const u = await requireUser("student");
  const a = await loadAssignment(u, assignmentId);
  const mine = await db(u, (tx) => tx.one<{ section_id: string; status: string | null }>(
    "select sp.section_id, s.status from student_profiles sp left join submissions s on s.student_id = sp.user_id and s.assignment_id = $2 where sp.user_id = $1", [u.id, assignmentId]));
  if (!a || !mine || mine.section_id !== a.section_id) return { error: "Assignment not found." };
  if (a.status !== "published") return { error: "This assignment is closed for submissions." };
  if (mine.status === "returned") return { error: "Your teacher has already marked this work." };
  const t = await textFrom(f);
  if (t.error) return { error: t.error };
  if (t.text.length < 20) return { error: "Write your answer, or upload a clear photo or PDF of your answer sheet." };
  await evaluate(u, a, u.id, t.text.slice(0, 40000), t);
  revalidatePath(`/app/assignments/${assignmentId}`);
  return { message: t.source === "scan" ? "Submitted. We read your answer sheet: check the text below matches what you wrote." : "Submitted. You can change it until your teacher marks it." };
}

/** A teacher scans a paper copy for a student (photo or PDF), or types it in. */
export async function submitForStudent(assignmentId: string, _: State, f: FormData): Promise<State> {
  const u = await requireUser(...STAFF);
  const studentId = String(f.get("student_id") ?? "");
  const a = await loadAssignment(u, assignmentId);
  if (!a) return { error: "Assignment not found." };
  const ok = await db(u, async (tx) =>
    (await visibleSectionIds(u, tx)).includes(a.section_id) &&
    !!(await tx.one("select 1 from student_profiles where user_id = $1 and section_id = $2", [studentId, a.section_id])));
  if (!ok) return { error: "Choose a student from this class." };
  const t = await textFrom(f);
  if (t.error) return { error: t.error };
  if (t.text.length < 20) return { error: "No answer text found. Upload a clearer photo, or type the answer." };
  const r = await evaluate(u, a, studentId, t.text.slice(0, 40000), t);
  revalidatePath(`/app/assignments/${assignmentId}`);
  return { message: `Read and marked: ${r.mark.marks}/${Number(a.max_marks)} provisional${r.ai.level === "high" ? " · possible AI-written text" : ""}${r.match && r.match.overlap >= 0.5 ? " · very similar to a classmate" : ""}.` };
}

async function ownsSubmission(u: User, submissionId: string) {
  return db(u, async (tx) => {
    const s = await tx.one<{ assignment_id: string; section_id: string; student_id: string; max_marks: number; title: string }>(
      `select s.assignment_id, a.section_id, s.student_id, a.max_marks, a.title from submissions s join assignments a on a.id = s.assignment_id where s.id = $1`, [submissionId]);
    return s && (await visibleSectionIds(u, tx)).includes(s.section_id) ? s : null;
  });
}

/** Teacher confirms or changes the marks and returns the work to the student. */
export async function returnSubmission(submissionId: string, _: State, f: FormData): Promise<State> {
  const u = await requireUser(...STAFF);
  const s = await ownsSubmission(u, submissionId);
  if (!s) return { error: "Not found." };
  const marks = Number(f.get("marks"));
  if (!(marks >= 0 && marks <= Number(s.max_marks))) return { error: `Marks must be between 0 and ${Number(s.max_marks)}.` };
  const feedback = String(f.get("feedback") ?? "").trim() || null;
  await db(u, async (tx) => {
    await tx.q("update submissions set marks = $2, feedback = $3, status = 'returned', returned_at = now(), reviewed_by = $4 where id = $1", [submissionId, marks, feedback, u.id]);
    await queue(tx, { institutionId: u.institutionId, recipientId: s.student_id, channel: "app", language: "en", subject: "Assignment marked", body: `${s.title}: ${marks}/${Number(s.max_marks)}` });
    await audit(u, tx, "assignment.return", { submissionId, marks });
  });
  await dispatch(u.institutionId);
  revalidatePath(`/app/assignments/${s.assignment_id}`);
  redirect(`/app/assignments/${s.assignment_id}`);
}

/** Return every unreviewed submission with its automatic mark, except those flagged for a closer look. */
export async function returnAllAuto(assignmentId: string) {
  const u = await requireUser(...STAFF);
  const n = await db(u, async (tx) => {
    const a = await tx.one<{ section_id: string; title: string; max_marks: number }>("select section_id, title, max_marks from assignments where id = $1", [assignmentId]);
    if (!a || !(await visibleSectionIds(u, tx)).includes(a.section_id)) throw new Error("Not your assignment");
    const rows = await tx.q<{ id: string; student_id: string; auto_marks: number }>(
      `update submissions set marks = auto_marks, feedback = auto_feedback, status = 'returned', returned_at = now(), reviewed_by = $2
       where assignment_id = $1 and status = 'submitted' and auto_marks is not null
         and coalesce(ai_level, 'low') <> 'high' and coalesce(similarity, 0) < 0.5
       returning id, student_id, auto_marks`, [assignmentId, u.id]);
    for (const r of rows)
      await queue(tx, { institutionId: u.institutionId, recipientId: r.student_id, channel: "app", language: "en", subject: "Assignment marked", body: `${a.title}: ${Number(r.auto_marks)}/${Number(a.max_marks)}` });
    await audit(u, tx, "assignment.return_all", { assignmentId, count: rows.length });
    return rows.length;
  });
  await dispatch(u.institutionId);
  revalidatePath(`/app/assignments/${assignmentId}`);
  return { message: `${n} returned with their automatic marks. Flagged submissions were left for you to review.` };
}
