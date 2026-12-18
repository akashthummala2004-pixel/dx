"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser, db, audit, visibleSectionIds } from "@/lib/auth";
import { gradeShort } from "@/lib/qgen";
import { dispatch, queue } from "@/lib/notify";

const MIX = {
  balanced: [0.3, 0.4, 0.3],
  foundational: [0.6, 0.3, 0.1],
  higher_order: [0.15, 0.35, 0.5],
} as const;
const BUCKETS = [["remember", "understand"], ["apply"], ["analyze", "evaluate", "create"]];

export async function createAssessment(_: unknown, form: FormData) {
  const u = await requireUser("teacher", "hod", "principal");
  const title = String(form.get("title") ?? "").trim();
  const pairs = form.getAll("sections").map(String).map((s) => s.split(":") as [string, string]);
  const chapters = form.getAll("chapters").map(String);
  const count = Math.max(3, Math.min(50, Number(form.get("count") ?? 10)));
  const duration = Math.max(5, Math.min(180, Number(form.get("duration") ?? 30)));
  const due = String(form.get("due") ?? "");
  const mix = MIX[(String(form.get("blueprint")) as keyof typeof MIX)] ?? MIX.balanced;
  if (!title) return { error: "Give the assessment a title." };
  if (!pairs.length) return { error: "Select at least one section." };

  const created = await db(u, async (tx) => {
    const visible = await visibleSectionIds(u, tx);
    const ids: string[] = [];
    for (const [sectionId, subjectId] of pairs) {
      if (!visible.includes(sectionId)) continue;
      const subjectChapters = (await tx.q<{ id: string }>("select id from topics where parent_id is null and subject_id = $1 and id = any($2::uuid[])", [subjectId, chapters])).map((c) => c.id);
      const pick = async (blooms: string[] | null, n: number, exclude: string[]) =>
        n <= 0 ? [] : tx.q<{ id: string }>(
          `select q.id from questions q left join topics t on t.id = q.topic_id
           where q.subject_id = $1 and q.status = 'approved' and q.language = 'en'
             and ($2::text[] is null or q.bloom = any($2::text[]))
             and (cardinality($3::uuid[]) = 0 or t.parent_id = any($3::uuid[]))
             and not (q.id = any($4::uuid[]))
           order by random() limit $5`,
          [subjectId, blooms, subjectChapters, exclude, n],
        );
      let chosen: string[] = [];
      for (const [i, share] of mix.entries()) chosen.push(...(await pick(BUCKETS[i], Math.round(count * share), chosen)).map((r) => r.id));
      chosen.push(...(await pick(null, count - chosen.length, chosen)).map((r) => r.id));
      chosen = chosen.slice(0, count);
      if (!chosen.length) continue;
      const a = await tx.one<{ id: string }>(
        `insert into assessments (institution_id, subject_id, section_id, title, created_by, duration_min, status, due_at)
         values ($1,$2,$3,$4,$5,$6,'draft',$7) returning id`,
        [u.institutionId, subjectId, sectionId, title, u.id, duration, due ? new Date(due).toISOString() : null],
      );
      for (const [i, q] of chosen.entries())
        await tx.q("insert into assessment_questions (institution_id, assessment_id, question_id, position, marks) values ($1,$2,$3,$4,1)", [u.institutionId, a!.id, q, i + 1]);
      ids.push(a!.id);
    }
    await audit(u, tx, "assessment.create", { title, sections: ids.length });
    return ids;
  });
  if (!created.length) return { error: "No approved questions match that blueprint. Approve questions in the bank first." };
  redirect(created.length === 1 ? `/app/assessments/${created[0]}` : "/app/assessments");
}

export async function setStatus(id: string, status: "published" | "closed" | "draft") {
  const u = await requireUser("teacher", "hod", "principal");
  const notify = await db(u, async (tx) => {
    const a = await tx.one<{ section_id: string; title: string; due_at: string | null }>("select section_id, title, due_at from assessments where id = $1", [id]);
    if (!a || !(await visibleSectionIds(u, tx)).includes(a.section_id)) throw new Error("Not allowed");
    await tx.q("update assessments set status = $2 where id = $1", [id, status]);
    await audit(u, tx, `assessment.${status}`, { id });
    if (status !== "published") return false;
    const students = await tx.q<{ user_id: string }>("select user_id from student_profiles where section_id = $1", [a.section_id]);
    for (const s of students)
      await queue(tx, { institutionId: u.institutionId, recipientId: s.user_id, channel: "app", subject: "New test assigned", body: `${a.title} is now open${a.due_at ? ` (due ${new Date(a.due_at).toLocaleDateString("en-IN")})` : ""}.` });
    return true;
  });
  if (notify) await dispatch(u.institutionId);
  revalidatePath(`/app/assessments/${id}`);
}

export async function removeFromAssessment(id: string, questionId: string) {
  const u = await requireUser("teacher", "hod", "principal");
  await db(u, (tx) => tx.q("delete from assessment_questions where assessment_id = $1 and question_id = $2 and exists (select 1 from assessments where id = $1 and status = 'draft')", [id, questionId]));
  revalidatePath(`/app/assessments/${id}`);
}

export async function submitAttempt(assessmentId: string, startedAt: string, form: FormData) {
  const u = await requireUser("student");
  const ctx = await db(u, async (tx) => {
    const a = await tx.one<{ id: string; subject_id: string; status: string }>(
      `select a.id, a.subject_id, a.status from assessments a
       where a.id = $1 and a.section_id = (select section_id from student_profiles where user_id = $2)`,
      [assessmentId, u.id],
    );
    if (!a || a.status !== "published") return null;
    const done = await tx.one("select 1 from attempts where assessment_id = $1 and student_id = $2 and submitted_at is not null", [assessmentId, u.id]);
    if (done) return null;
    const qs = await tx.q<{ id: string; type: string; stem: string; answer: string; topic_id: string | null; marks: number }>(
      `select q.id, q.type, q.stem, q.answer, q.topic_id, aq.marks from assessment_questions aq join questions q on q.id = aq.question_id
       where aq.assessment_id = $1 order by aq.position`,
      [assessmentId],
    );
    return { a, qs };
  });
  if (!ctx) redirect(`/app/assessments/${assessmentId}`);

  // grade outside the transaction (short answers may call the AI)
  const graded = await Promise.all(
    ctx.qs.map(async (q) => {
      const response = String(form.get(`q_${q.id}`) ?? "").trim();
      const marks = Number(q.marks);
      if (q.type === "short") {
        const g = await gradeShort(q.stem, q.answer, response);
        return { q, response, score: g.score * marks, max: marks, correct: g.score >= 0.75, feedback: g.feedback };
      }
      const ok = response === q.answer;
      return { q, response, score: ok ? marks : 0, max: marks, correct: ok, feedback: null as string | null };
    }),
  );
  await db(u, async (tx) => {
    const total = graded.reduce((s, g) => s + g.score, 0);
    const max = graded.reduce((s, g) => s + g.max, 0);
    const at = await tx.one<{ id: string }>(
      `insert into attempts (institution_id, assessment_id, student_id, subject_id, mode, started_at, submitted_at, score, max_score)
       values ($1,$2,$3,$4,'assessment',$5,now(),$6,$7) returning id`,
      [u.institutionId, assessmentId, u.id, ctx.a.subject_id, startedAt || new Date().toISOString(), total, max],
    );
    for (const g of graded)
      await tx.q(
        `insert into responses (institution_id, attempt_id, student_id, question_id, topic_id, response, is_correct, score, max_score, feedback)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [u.institutionId, at!.id, u.id, g.q.id, g.q.topic_id, g.response, g.correct, g.score, g.max, g.feedback],
      );
  });
  redirect(`/app/assessments/${assessmentId}?submitted=1`);
}
