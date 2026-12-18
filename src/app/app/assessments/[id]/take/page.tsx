import { redirect } from "next/navigation";
import { requireUser, db } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { submitAttempt } from "../../actions";
import { TakeForm } from "./take-form";

export default async function Take({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser("student");
  const { id } = await params;
  const data = await db(u, async (tx) => {
    const a = await tx.one<{ id: string; title: string; duration_min: number; subject: string; status: string }>(
      `select a.id, a.title, a.duration_min, s.name as subject, a.status from assessments a join subjects s on s.id = a.subject_id
       where a.id = $1 and a.section_id = (select section_id from student_profiles where user_id = $2)`, [id, u.id]);
    if (!a) return null;
    const done = await tx.one("select 1 from attempts where assessment_id = $1 and student_id = $2 and submitted_at is not null", [id, u.id]);
    // answers are deliberately NOT sent to the browser
    const qs = await tx.q<{ id: string; type: string; stem: string; options: string[] | null }>(
      `select q.id, q.type, q.stem, q.options from assessment_questions aq join questions q on q.id = aq.question_id
       where aq.assessment_id = $1 order by aq.position`, [id]);
    return { a, done: !!done, qs };
  });
  if (!data || data.done || data.a.status !== "published") redirect(`/app/assessments/${id}`);
  return (
    <>
      <PageHeader title={data.a.title} subtitle={`${data.a.subject} · ${data.qs.length} questions · ${data.a.duration_min} minutes`} />
      <TakeForm action={submitAttempt.bind(null, id, new Date().toISOString())} questions={data.qs} minutes={data.a.duration_min} />
    </>
  );
}
