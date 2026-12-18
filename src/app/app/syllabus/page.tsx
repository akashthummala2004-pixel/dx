import Link from "next/link";
import { requireUser, db } from "@/lib/auth";
import { teacherSections } from "@/lib/queries";
import { Card, Empty, PageHeader } from "@/components/ui";
import { Submit } from "@/components/form-bits";
import { saveCoverage } from "./actions";

export default async function Syllabus({ searchParams }: { searchParams: Promise<{ section?: string; subject?: string }> }) {
  const u = await requireUser("teacher", "hod", "principal");
  const sp = await searchParams;
  const data = await db(u, async (tx) => {
    const pairs = await teacherSections(u, tx);
    const cur = pairs.find((p) => p.id === sp.section && p.subject_id === sp.subject) ?? pairs[0];
    if (!cur) return null;
    const topics = await tx.q<{ id: string; name: string; chapter: string; covered_on: string | null }>(
      `select t.id, t.name, c.name as chapter, to_char(p.covered_on, 'YYYY-MM-DD') as covered_on
       from topics t join topics c on c.id = t.parent_id left join syllabus_progress p on p.topic_id = t.id and p.section_id = $2
       where t.subject_id = $1 order by c.position, t.position`, [cur.subject_id, cur.id]);
    return { pairs, cur, topics };
  });
  if (!data) return <Empty title="You have no teaching assignments yet." />;
  const { pairs, cur, topics } = data;
  const done = topics.filter((t) => t.covered_on).length;
  const chapters = [...new Set(topics.map((t) => t.chapter))];
  return (
    <>
      <PageHeader title="Syllabus coverage" subtitle="Tick sub-topics as you teach them. Coverage drives the leadership dashboard, and adaptive practice only targets taught topics." />
      <div className="no-print mb-4 flex flex-wrap gap-2">
        {pairs.map((p) => (
          <Link key={p.id + p.subject_id} href={`/app/syllabus?section=${p.id}&subject=${p.subject_id}`}
            className={`rounded-full px-3 py-1 text-sm ${p.id === cur.id && p.subject_id === cur.subject_id ? "bg-brand-600 text-white" : "bg-white ring-1 ring-slate-300"}`}>{p.subject} · {p.label}</Link>
        ))}
      </div>
      <Card title={`${cur.subject} · ${cur.label}: ${done}/${topics.length} sub-topics covered (${topics.length ? Math.round((100 * done) / topics.length) : 0}%)`}>
        {topics.length === 0 ? <Empty title="No syllabus loaded for this subject">Ask your administrator to import it under Administration → Subjects.</Empty> : (
          <form action={saveCoverage.bind(null, cur.id, cur.subject_id)}>
            {chapters.map((c) => (
              <fieldset key={c} className="mb-4">
                <legend className="mb-1 font-semibold">{c}</legend>
                {topics.filter((t) => t.chapter === c).map((t) => (
                  <label key={t.id} className="flex items-center gap-3 rounded px-2 py-1 text-sm hover:bg-slate-50">
                    <input type="checkbox" name={`t_${t.id}`} defaultChecked={!!t.covered_on} />
                    <span className="flex-1">{t.name}</span>
                    <input type="date" name={`d_${t.id}`} defaultValue={t.covered_on ?? ""} className="input !w-40 !py-0.5" />
                  </label>
                ))}
              </fieldset>
            ))}
            <Submit>Save coverage</Submit>
          </form>
        )}
      </Card>
    </>
  );
}
