import Link from "next/link";
import { requireUser, db } from "@/lib/auth";
import { sectionSubjects, studentContext } from "@/lib/queries";
import { Card, Empty, MasteryCell, PageHeader } from "@/components/ui";
import { PracticeCard } from "./practice-card";

export default async function Practice({ searchParams }: { searchParams: Promise<{ subject?: string }> }) {
  const u = await requireUser("student");
  const sp = await searchParams;
  const data = await db(u, async (tx) => {
    const ctx = await studentContext(tx, u.id);
    if (!ctx) return null;
    const subjects = await sectionSubjects(tx, ctx.section_id);
    const subjectId = subjects.find((s) => s.id === sp.subject)?.id ?? subjects[0]?.id;
    if (!subjectId) return { subjects, subjectId: null, topics: [], q: null, target: null };
    // mastery per sub-topic (unseen topics count as 50%), weakest first
    const topics = await tx.q<{ id: string; name: string; chapter: string; mastery: number | null; attempts: number; covered: boolean }>(
      `select t.id, t.name, c.name as chapter, m.mastery, coalesce(m.attempts, 0) as attempts,
              exists (select 1 from syllabus_progress p where p.topic_id = t.id and p.section_id = $3) as covered
       from topics t join topics c on c.id = t.parent_id
       left join topic_mastery m on m.topic_id = t.id and m.student_id = $2
       where t.subject_id = $1 order by coalesce(m.mastery, 50), m.attempts nulls first`,
      [subjectId, u.id, ctx.section_id],
    );
    const candidates = topics.filter((t) => t.covered || t.attempts > 0);
    for (const target of candidates.length ? candidates : topics) {
      const m = target.mastery ?? 50;
      const difficulty = m < 40 ? 1 : m < 75 ? 2 : 3;
      const q = await tx.one<{ id: string; stem: string; options: string[]; difficulty: number }>(
        `select q.id, q.stem, q.options, q.difficulty from questions q
         where q.topic_id = $1 and q.status = 'approved' and q.type in ('mcq', 'true_false') and q.language = 'en'
           and not exists (select 1 from responses r where r.question_id = q.id and r.student_id = $2 and r.is_correct and r.answered_at > now() - interval '7 days')
         order by abs(q.difficulty - $3), random() limit 1`,
        [target.id, u.id, difficulty],
      );
      if (q) return { subjects, subjectId, topics, q, target: { ...target, difficulty } };
    }
    return { subjects, subjectId, topics, q: null, target: null };
  });
  if (!data) return <Empty title="Student profile not found" />;
  return (
    <>
      <PageHeader title="Adaptive practice" subtitle="Questions come from your weakest sub-topics and get harder as you improve. Wrong answers get a hint before the answer is shown." />
      <div className="no-print mb-4 flex flex-wrap gap-2">
        {data.subjects.map((s) => (
          <Link key={s.id} href={`/app/practice?subject=${s.id}`} className={`rounded-full px-3 py-1 text-sm ${s.id === data.subjectId ? "bg-brand-600 text-white" : "bg-white ring-1 ring-slate-300"}`}>{s.name}</Link>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {data.q && data.target ? (
            <PracticeCard key={`${data.q.id}-${data.topics.reduce((n, t) => n + t.attempts, 0)}`} q={data.q} topic={`${data.target.chapter} › ${data.target.name}`} level={data.target.difficulty} />
          ) : (
            <Empty title="You've mastered everything available 🎉">Ask your teacher to add more questions, or chat with the AI tutor.</Empty>
          )}
        </div>
        <Card title="Your sub-topic mastery">
          <ul className="grid gap-1.5">
            {data.topics.map((t) => (
              <li key={t.id} className={`flex items-center gap-2 text-sm ${data.target?.id === t.id ? "font-semibold" : ""}`}>
                <span className="w-11 shrink-0"><MasteryCell value={t.mastery} /></span>
                <span className="truncate" title={`${t.chapter} › ${t.name}`}>{t.name}</span>
                {data.target?.id === t.id && <span className="ml-auto text-xs text-brand-700">← now</span>}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
