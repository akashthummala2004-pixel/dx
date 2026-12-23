"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser, db, visibleSectionIds, audit, type User } from "@/lib/auth";
import type { Tx } from "@/lib/db";
import { queue, dispatch } from "@/lib/notify";

type State = { error?: string; message?: string } | null;
const ADMIN = ["management", "principal"] as const;
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

async function examForAdmin(u: User, tx: Tx, examId: string) {
  const e = await tx.one<{ id: string; branch_id: string | null; status: string; name: string }>("select id, branch_id, status, name from exams where id = $1", [examId]);
  if (!e) return null;
  return u.role === "management" || e.branch_id === u.branchId ? e : null;
}

export async function createExam(_: State, f: FormData): Promise<State> {
  const u = await requireUser(...ADMIN);
  const name = String(f.get("name") ?? "").trim();
  const year = String(f.get("academic_year") ?? "").trim() || "2026-27";
  const start = String(f.get("start_date") ?? "");
  const end = String(f.get("end_date") ?? "");
  const max = Number(f.get("max_marks") ?? 100);
  const pass = Number(f.get("pass_pct") ?? 33); // pass mark as a % of the maximum
  const sections = f.getAll("sections").map(String);
  if (!name) return { error: "Name the examination, e.g. “Term 1 examination”." };
  if ((start && !isDate(start)) || (end && !isDate(end)) || (start && end && end < start)) return { error: "Check the start and end dates." };
  if (!(max > 0) || !(pass >= 0 && pass <= 100)) return { error: "Maximum marks must be above 0 and the pass mark between 0 and 100%." };
  if (!sections.length) return { error: "Choose the classes sitting this examination." };
  const id = await db(u, async (tx) => {
    const allowed = new Set(await visibleSectionIds(u, tx));
    const chosen = sections.filter((s) => allowed.has(s));
    const e = (await tx.one<{ id: string }>(
      "insert into exams (institution_id, branch_id, name, academic_year, start_date, end_date, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning id",
      [u.institutionId, u.role === "principal" ? u.branchId : null, name, year, start || null, end || null, u.id]))!;
    // one paper for every subject taught in each chosen section
    const papers = await tx.q<{ id: string }>(
      `insert into exam_papers (institution_id, exam_id, section_id, subject_id, max_marks, pass_marks)
       select distinct $1::uuid, $2::uuid, ta.section_id, ta.subject_id, $3::numeric, $4::numeric from teacher_assignments ta where ta.section_id = any($5::uuid[])
       returning id`, [u.institutionId, e.id, max, Math.round(pass * max) / 100, chosen]);
    await audit(u, tx, "exam.create", { id: e.id, name, papers: papers.length });
    return e.id;
  });
  redirect(`/app/exams/${id}`);
}

/** Dates, times and maximum marks for every paper (the examination schedule). */
export async function saveSchedule(examId: string, _: State, f: FormData): Promise<State> {
  const u = await requireUser(...ADMIN);
  return db(u, async (tx) => {
    if (!(await examForAdmin(u, tx, examId))) return { error: "Not found." };
    const papers = await tx.q<{ id: string }>("select id from exam_papers where exam_id = $1", [examId]);
    for (const p of papers) {
      const d = String(f.get(`d_${p.id}`) ?? "");
      const t = String(f.get(`t_${p.id}`) ?? "");
      const m = Number(f.get(`m_${p.id}`));
      if (d && !isDate(d)) return { error: "One of the dates is invalid." };
      if (!(m > 0)) return { error: "Maximum marks must be above 0." };
      // keep the pass mark at the same percentage when the maximum changes
      await tx.q("update exam_papers set exam_date = $2, start_time = $3, pass_marks = round(pass_marks * $4 / max_marks, 1), max_marks = $4 where id = $1",
        [p.id, d || null, /^\d{2}:\d{2}$/.test(t) ? t : null, m]);
    }
    await audit(u, tx, "exam.schedule", { examId });
    revalidatePath(`/app/exams/${examId}`);
    return { message: "Schedule saved. Parents see it on their Examinations page." };
  });
}

async function paperAccess(u: User, tx: Tx, paperId: string) {
  const p = await tx.one<{ id: string; exam_id: string; section_id: string; subject_id: string; max_marks: number; submitted_at: string | null; status: string; branch_id: string | null }>(
    `select p.id, p.exam_id, p.section_id, p.subject_id, p.max_marks, p.submitted_at, e.status, e.branch_id
     from exam_papers p join exams e on e.id = p.exam_id where p.id = $1`, [paperId]);
  if (!p) return null;
  const admin = u.role === "management" || (u.role === "principal" && (await visibleSectionIds(u, tx)).includes(p.section_id));
  const teaches = u.role === "teacher" && !!(await tx.one("select 1 from teacher_assignments where teacher_id = $1 and section_id = $2 and subject_id = $3", [u.id, p.section_id, p.subject_id]));
  return admin || teaches ? { ...p, admin } : null;
}

/** Enter or correct marks. Teachers can edit until they submit; afterwards only an administrator can. */
export async function saveMarks(paperId: string, _: State, f: FormData): Promise<State> {
  const u = await requireUser("teacher", ...ADMIN);
  const submit = f.get("intent") === "submit";
  return db(u, async (tx) => {
    const p = await paperAccess(u, tx, paperId);
    if (!p) return { error: "You can't enter marks for this paper." };
    if (p.submitted_at && !p.admin) return { error: "Marks were submitted and are locked. Ask the principal to unlock the sheet for corrections." };
    const max = Number(p.max_marks);
    const roster = await tx.q<{ id: string; name: string; marks: number | null; absent: boolean | null }>(
      `select u.id, u.name, m.marks, m.absent from student_profiles sp join users u on u.id = sp.user_id
       left join exam_marks m on m.paper_id = $2 and m.student_id = u.id where sp.section_id = $1 and u.active`, [p.section_id, paperId]);
    let changed = 0, missing = 0;
    for (const r of roster) {
      const raw = String(f.get(`m_${r.id}`) ?? "").trim();
      const absent = f.get(`a_${r.id}`) === "on";
      const remarks = String(f.get(`r_${r.id}`) ?? "").trim() || null;
      const marks = absent || raw === "" ? null : Number(raw);
      if (marks != null && !(marks >= 0 && marks <= max)) return { error: `${r.name}: marks must be between 0 and ${max}.` };
      if (marks == null && !absent) { missing++; if (raw === "" && r.marks == null && !r.absent && !remarks) continue; }
      const before = r.absent ? "AB" : r.marks == null ? "" : String(Number(r.marks));
      const after = absent ? "AB" : marks == null ? "" : String(marks);
      if (before !== after) changed++;
      await tx.q(
        `insert into exam_marks (institution_id, paper_id, student_id, marks, absent, remarks, entered_by) values ($1,$2,$3,$4,$5,$6,$7)
         on conflict (paper_id, student_id) do update set marks = excluded.marks, absent = excluded.absent, remarks = excluded.remarks,
           entered_by = case when exam_marks.marks is distinct from excluded.marks or exam_marks.absent <> excluded.absent then excluded.entered_by else exam_marks.entered_by end,
           entered_at = case when exam_marks.marks is distinct from excluded.marks or exam_marks.absent <> excluded.absent then now() else exam_marks.entered_at end`,
        [u.institutionId, paperId, r.id, marks, absent, remarks, u.id]);
    }
    if (submit && missing) return { error: `${missing} student(s) have no marks. Enter marks or tick Absent before submitting.` };
    if (submit) await tx.q("update exam_papers set submitted_at = now(), submitted_by = $2 where id = $1", [paperId, u.id]);
    // corrections after results are out are always visible in the audit log
    await audit(u, tx, p.status === "published" ? "exam.marks_correction" : submit ? "exam.marks_submit" : "exam.marks_save", { paperId, changed });
    revalidatePath(`/app/exams/${p.exam_id}`);
    revalidatePath(`/app/exams/${p.exam_id}/paper/${paperId}`);
    return { message: submit ? "Submitted and locked. The principal can now publish results." : `Saved${changed ? ` (${changed} changed)` : ""}. ${missing ? `${missing} still to enter.` : "All entered: submit when ready."}` };
  });
}

export async function unlockPaper(paperId: string) {
  const u = await requireUser(...ADMIN);
  await db(u, async (tx) => {
    const p = await paperAccess(u, tx, paperId);
    if (!p?.admin) throw new Error("Not allowed");
    await tx.q("update exam_papers set submitted_at = null, submitted_by = null where id = $1", [paperId]);
    await audit(u, tx, "exam.unlock", { paperId });
    revalidatePath(`/app/exams/${p.exam_id}`);
  });
  return { message: "Unlocked: the subject teacher can correct marks again." };
}

export async function setExamPublished(examId: string, publish: boolean) {
  const u = await requireUser(...ADMIN);
  const r = await db(u, async (tx) => {
    const e = await examForAdmin(u, tx, examId);
    if (!e) return { error: "Not found." };
    if (publish) {
      const open = (await tx.one<{ n: number }>("select count(*)::int as n from exam_papers where exam_id = $1 and submitted_at is null", [examId]))!.n;
      if (open) return { error: `${open} paper(s) are not submitted yet. Every subject teacher must submit marks first.` };
      await tx.q("update exams set status = 'published', published_at = now() where id = $1", [examId]);
      const parents = await tx.q<{ guardian_id: string; name: string }>(
        `select distinct sp.guardian_id, u.name from exam_papers p join student_profiles sp on sp.section_id = p.section_id join users u on u.id = sp.user_id
         where p.exam_id = $1 and sp.guardian_id is not null`, [examId]);
      for (const p of parents)
        await queue(tx, { institutionId: u.institutionId, recipientId: p.guardian_id, channel: "app", subject: "Results published", body: `${e.name} results for ${p.name.split(" ")[0]} are out. Open Examinations to see the report card.` });
      await audit(u, tx, "exam.publish", { examId, parents: parents.length });
      return { message: `Published. ${parents.length} parents notified.` };
    }
    await tx.q("update exams set status = 'draft', published_at = null where id = $1", [examId]);
    await audit(u, tx, "exam.unpublish", { examId });
    return { message: "Results hidden from parents again." };
  });
  await dispatch(u.institutionId);
  revalidatePath(`/app/exams/${examId}`);
  return r;
}

export async function deleteExam(examId: string) {
  const u = await requireUser(...ADMIN);
  await db(u, async (tx) => {
    const e = await examForAdmin(u, tx, examId);
    if (!e) throw new Error("Not found");
    if (e.status === "published") throw new Error("Unpublish the results before deleting.");
    await tx.q("delete from exams where id = $1", [examId]);
    await audit(u, tx, "exam.delete", { examId, name: e.name });
  });
  redirect("/app/exams");
}

/** Grading scale, one band per line: "A1 91 10" (grade, minimum %, optional grade point). */
export async function saveGrading(_: State, f: FormData): Promise<State> {
  const u = await requireUser("management");
  const lines = String(f.get("scale") ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const bands: { grade: string; min: number; point?: number }[] = [];
  for (const l of lines) {
    const m = l.match(/^(\S+)\s+(\d{1,3})(?:\s+(\d+(?:\.\d+)?))?$/);
    if (!m || Number(m[2]) > 100) return { error: `Can't read “${l}”. Use: GRADE MIN% [POINT], e.g. “A1 91 10”.` };
    bands.push({ grade: m[1], min: Number(m[2]), ...(m[3] ? { point: Number(m[3]) } : {}) });
  }
  if (!bands.some((b) => b.min === 0)) return { error: "Include a band starting at 0." };
  await db(u, async (tx) => {
    await tx.q("update institutions set grading = $1", [JSON.stringify(bands.sort((a, b) => b.min - a.min))]);
    await audit(u, tx, "settings.grading", { bands: bands.length });
  });
  revalidatePath("/app/exams");
  return { message: "Grading scale saved." };
}
