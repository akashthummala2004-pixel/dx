"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser, db, visibleSectionIds, audit } from "@/lib/auth";
import { MASTERY_ALERT } from "@/lib/analytics";
import { dispatch, localize, queue } from "@/lib/notify";

export async function createRevisionQuiz(sectionId: string, subjectId: string) {
  const u = await requireUser("teacher", "hod", "principal");
  const id = await db(u, async (tx) => {
    if (!(await visibleSectionIds(u, tx)).includes(sectionId)) throw new Error("Not your section");
    const weak = await tx.q<{ topic_id: string; name: string }>(
      `select m.topic_id, t.name from topic_mastery m join student_profiles sp on sp.user_id = m.student_id join topics t on t.id = m.topic_id
       where sp.section_id = $1 and t.subject_id = $2 group by m.topic_id, t.name having avg(m.mastery) < $3 order by avg(m.mastery) limit 5`,
      [sectionId, subjectId, MASTERY_ALERT],
    );
    if (!weak.length) return null;
    const qs = await tx.q<{ id: string }>(
      `select id from (
         select q.id, row_number() over (partition by q.topic_id order by random()) as rn
         from questions q where q.topic_id = any($1::uuid[]) and q.status = 'approved'
       ) x where rn <= 3 limit 15`,
      [weak.map((w) => w.topic_id)],
    );
    if (!qs.length) return null;
    const a = await tx.one<{ id: string }>(
      `insert into assessments (institution_id, subject_id, section_id, title, created_by, duration_min, status, due_at)
       values ($1,$2,$3,$4,$5,20,'draft', now() + interval '3 days') returning id`,
      [u.institutionId, subjectId, sectionId, `Revision quiz: ${weak.slice(0, 2).map((w) => w.name).join(", ")}${weak.length > 2 ? " +" + (weak.length - 2) : ""}`, u.id],
    );
    for (const [i, q] of qs.entries())
      await tx.q("insert into assessment_questions (institution_id, assessment_id, question_id, position, marks) values ($1,$2,$3,$4,1)", [u.institutionId, a!.id, q.id, i + 1]);
    await audit(u, tx, "assessment.revision_created", { sectionId, topics: weak.map((w) => w.name) });
    return a!.id;
  });
  if (!id) return { error: "No weak sub-topics with approved questions. Add questions to the bank first." };
  redirect(`/app/assessments/${id}`);
}

export async function sendParentNudges(sectionId: string, subjectId: string) {
  const u = await requireUser("teacher", "hod", "principal");
  // 1) read
  const plan = await db(u, async (tx) => {
    if (!(await visibleSectionIds(u, tx)).includes(sectionId)) throw new Error("Not your section");
    const subject = await tx.one<{ name: string }>("select name from subjects where id = $1", [subjectId]);
    const students = await tx.q<{ id: string; name: string; guardian_id: string | null; lang: string; absents: number }>(
      `select u.id, u.name, sp.guardian_id, coalesce(g.preferred_language, 'en') as lang,
              (select count(*) from attendance a where a.student_id = u.id and a.status = 'absent' and a.date >= current_date - 7)::int as absents
       from student_profiles sp join users u on u.id = sp.user_id left join users g on g.id = sp.guardian_id
       where sp.section_id = $1 order by sp.roll_no`,
      [sectionId],
    );
    const mastery = await tx.q<{ student_id: string; topic: string; mastery: number }>(
      `select m.student_id, t.name as topic, m.mastery from topic_mastery m join topics t on t.id = m.topic_id
       join student_profiles sp on sp.user_id = m.student_id where sp.section_id = $1 and t.subject_id = $2`,
      [sectionId, subjectId],
    );
    return { subject: subject?.name ?? "", students, mastery };
  });
  // 2) compose + translate outside the transaction
  const messages: { recipient: string; lang: string; body: string }[] = [];
  for (const s of plan.students) {
    if (!s.guardian_id) continue;
    const mine = plan.mastery.filter((m) => m.student_id === s.id).sort((a, b) => b.mastery - a.mastery);
    const strong = mine.filter((m) => m.mastery >= 75).slice(0, 2).map((m) => m.topic);
    const weak = mine.filter((m) => m.mastery < 55).slice(-2).map((m) => m.topic);
    const first = s.name.split(" ")[0];
    const body = [
      `Weekly ${plan.subject} update for ${first}.`,
      strong.length ? `Doing well in: ${strong.join(", ")}.` : null,
      weak.length ? `Needs practice in: ${weak.join(", ")}. Please ask ${first} to spend 15 minutes on "Adaptive practice" in the app today.` : `${first} is on track this week. Keep encouraging daily revision!`,
      s.absents ? `${first} was absent ${s.absents} day(s) this week.` : null,
      `- ${u.name.split(" (")[0]}`,
    ].filter(Boolean).join("\n");
    messages.push({ recipient: s.guardian_id, lang: s.lang, body: await localize(body, s.lang) });
  }
  // 3) queue
  await db(u, async (tx) => {
    for (const m of messages)
      await queue(tx, { institutionId: u.institutionId, recipientId: m.recipient, channel: "whatsapp", language: m.lang, subject: `${plan.subject}: weekly progress`, body: m.body });
    await audit(u, tx, "notify.parent_nudges", { sectionId, count: messages.length });
  });
  const n = await dispatch(u.institutionId);
  revalidatePath("/app/notifications");
  return { message: `${messages.length} bilingual WhatsApp nudges queued, ${n} dispatched. See Notifications.` };
}
