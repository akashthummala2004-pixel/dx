import Link from "next/link";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { MASTERY_ALERT, revisionAlerts, sectionHeatmap, studentHeatmap, type Cell, type TopicCol } from "@/lib/analytics";
import { authorSubjects } from "@/lib/queries";
import { Card, Empty, Legend, MasteryCell, PageHeader } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { createRevisionQuiz, sendParentNudges } from "./actions";

export default async function Heatmap({ searchParams }: { searchParams: Promise<{ subject?: string; section?: string }> }) {
  const u = await requireUser("teacher", "hod", "principal", "management");
  const sp = await searchParams;
  const data = await db(u, async (tx) => {
    const visible = await visibleSectionIds(u, tx);
    const subjects = await authorSubjects(u, tx);
    const subjectId = subjects.find((s) => s.id === sp.subject)?.id ?? subjects[0]?.id;
    if (!subjectId) return null;
    const sectionId = sp.section && visible.includes(sp.section) ? sp.section : null;
    const grid = sectionId ? await studentHeatmap(tx, subjectId, sectionId) : await sectionHeatmap(tx, subjectId, visible);
    const alerts = await revisionAlerts(tx, sectionId ? [sectionId] : visible, [subjectId]);
    const section = sectionId
      ? await tx.one<{ label: string }>("select s.grade || ' ' || s.name || ' · ' || b.name as label from sections s join branches b on b.id = s.branch_id where s.id = $1", [sectionId])
      : null;
    return { subjects, subjectId, sectionId, section, grid, alerts };
  });
  if (!data) return <Empty title="No subjects assigned yet." />;
  const { grid, subjectId, sectionId } = data;
  const subject = data.subjects.find((s) => s.id === subjectId)!;
  const chapters = groupChapters(grid.topics);

  return (
    <>
      <PageHeader
        title="Knowledge gap heatmap"
        subtitle={sectionId ? <><Link className="text-brand-700 hover:underline" href={`/app/heatmap?subject=${subjectId}`}>All sections</Link> › {data.section?.label}</> : `${subject.name} · ${subject.grade}: every section, every sub-topic, before the exam`}
        actions={sectionId && (u.role === "teacher" || u.role === "principal" || u.role === "hod") ? (
          <>
            <ActionButton action={createRevisionQuiz.bind(null, sectionId, subjectId)} className="btn-primary" pending="Building quiz…">Create revision quiz on weak topics</ActionButton>
            <ActionButton action={sendParentNudges.bind(null, sectionId, subjectId)} className="btn-secondary" pending="Translating & queuing…" confirm="Send this week's progress nudge to every parent in this section on WhatsApp, in their preferred language?">Send parent nudges</ActionButton>
          </>
        ) : undefined}
      />
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        {data.subjects.map((s) => (
          <Link key={s.id} href={`/app/heatmap?subject=${s.id}${sectionId ? `&section=${sectionId}` : ""}`}
            className={`rounded-full px-3 py-1 text-sm ${s.id === subjectId ? "bg-brand-600 text-white" : "bg-white ring-1 ring-slate-300 hover:bg-slate-50"}`}>
            {s.name} <span className="opacity-70">· {s.grade}</span>
          </Link>
        ))}
        <div className="ml-auto"><Legend /></div>
      </div>

      <Card>
        {grid.rows.length === 0 ? <Empty title="No assessment data yet">Publish a quiz to start filling the heatmap.</Empty> : (
          <div className="overflow-x-auto">
            <table className="border-separate border-spacing-1">
              <thead>
                <tr>
                  <th />
                  {chapters.map((c) => (
                    <th key={c.name} colSpan={c.topics.length} className="border-b-2 border-slate-200 px-1 pb-1 text-left text-xs font-semibold text-slate-700">{c.name}</th>
                  ))}
                  <th />
                </tr>
                <tr>
                  <th className="th sticky left-0 bg-white">{sectionId ? "Student" : "Section"}</th>
                  {grid.topics.map((t) => (
                    <th key={t.id} className="h-28 w-12 align-bottom">
                      <div className="mx-auto w-4 rotate-180 text-left text-[11px] font-medium leading-tight text-slate-600 [writing-mode:vertical-rl]" title={t.name}>
                        {t.name}{t.covered === false && <span className="text-slate-400"> (not yet taught)</span>}
                      </div>
                    </th>
                  ))}
                  <th className="th">Avg</th>
                </tr>
              </thead>
              <tbody>
                {grid.rows.map((r) => {
                  const rowCells = new Map(grid.cells.filter((c) => c.rowId === r.id).map((c) => [c.topicId, c]));
                  const vals = [...rowCells.values()].map((c) => c.mastery).filter((m): m is number => m != null);
                  const avg = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
                  return (
                    <tr key={r.id}>
                      <td className="sticky left-0 whitespace-nowrap bg-white pr-3 text-sm">
                        {sectionId ? (
                          <Link href={`/app/students/${r.id}`} className="font-medium text-brand-700 hover:underline">{"roll" in r ? `${r.roll}. ` : ""}{r.label}</Link>
                        ) : (
                          <Link href={`/app/heatmap?subject=${subjectId}&section=${r.id}`} className="font-medium text-brand-700 hover:underline">
                            {r.label} <span className="font-normal text-slate-500">· {"branch" in r ? r.branch : ""}</span>
                          </Link>
                        )}
                      </td>
                      {grid.topics.map((t) => <td key={t.id}><MasteryCell value={rowCells.get(t.id)?.mastery ?? null} title={cellTitle(t, rowCells.get(t.id))} /></td>)}
                      <td><MasteryCell value={avg} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="mt-4">
        <Card title={`Revision alerts (mastery below ${MASTERY_ALERT}%)`}>
          {data.alerts.length === 0 ? <p className="text-sm text-slate-600">Nothing below the threshold. 🎉</p> : (
            <ul className="grid gap-2 md:grid-cols-2">
              {data.alerts.map((a) => (
                <li key={a.section_id + a.topic_id} className="flex items-start gap-3 rounded-lg border border-slate-200 p-3">
                  <div className="w-12 shrink-0"><MasteryCell value={a.mastery} /></div>
                  <div className="text-sm">
                    <div className="font-medium">{a.topic} <span className="font-normal text-slate-500">({a.chapter})</span></div>
                    <div className="text-slate-600">{a.section} · {a.branch}: {a.struggling} of {a.students} students below 50%.</div>
                    <div className="mt-1 flex gap-3 text-xs">
                      <Link className="text-brand-700 hover:underline" href={`/app/copilot?kind=remedial&subject=${a.subject_id}&topic=${encodeURIComponent(a.topic)}`}>Generate remedial plan →</Link>
                      {!sectionId && <Link className="text-brand-700 hover:underline" href={`/app/heatmap?subject=${subjectId}&section=${a.section_id}`}>See students →</Link>}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

function groupChapters(topics: TopicCol[]) {
  const out: { name: string; topics: TopicCol[] }[] = [];
  for (const t of topics) {
    const last = out[out.length - 1];
    if (last?.name === t.chapter) last.topics.push(t);
    else out.push({ name: t.chapter, topics: [t] });
  }
  return out;
}

const cellTitle = (t: TopicCol, c?: Cell) => `${t.chapter} › ${t.name}${c ? `: ${c.mastery}% (${c.n} ${c.n === 1 ? "record" : "records"})` : ": no data"}`;
