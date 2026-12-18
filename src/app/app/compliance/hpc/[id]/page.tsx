import { notFound } from "next/navigation";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { attendanceSummary, studentContext, studentMastery } from "@/lib/queries";
import { Markdown, PageHeader, pct } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { PrintButton } from "@/components/print-button";
import { draftRemarks } from "./actions";

const band = (m: number) => (m >= 85 ? ["Advanced", "Consistently applies concepts in new situations"] : m >= 65 ? ["Proficient", "Understands and applies most concepts"] : m >= 45 ? ["Developing", "Understands basics; needs practice applying"] : ["Beginner", "Needs guided support and re-teaching"]);

export default async function HPC({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser("teacher", "hod", "principal", "management");
  const { id } = await params;
  const data = await db(u, async (tx) => {
    const ctx = await studentContext(tx, id);
    if (!ctx || !(await visibleSectionIds(u, tx)).includes(ctx.section_id)) return null;
    const [mastery, att, remarks, practice] = await Promise.all([
      studentMastery(tx, id),
      attendanceSummary(tx, id),
      tx.one<{ content: string }>("select content from copilot_docs where kind = 'hpc_remarks' and input->>'student_id' = $1 order by created_at desc limit 1", [id]),
      tx.one<{ n: number }>("select count(*)::int as n from responses r join attempts t on t.id = r.attempt_id where t.student_id = $1 and t.mode = 'practice'", [id]),
    ]);
    const inst = await tx.one<{ name: string; board: string | null; kind: string }>("select name, board, kind from institutions where id = $1", [u.institutionId]);
    return { ctx, mastery, att, remarks: remarks?.content ?? null, practice: practice?.n ?? 0, inst };
  });
  if (!data) notFound();
  const { ctx, mastery, att, inst } = data;
  const subjects = Object.values(mastery.reduce<Record<string, { name: string; rows: typeof mastery }>>((a, m) => ((a[m.subject_id] ??= { name: m.subject, rows: [] }).rows.push(m), a), {}));
  const attPct = att?.days ? Math.round((100 * (att.present + att.late)) / att.days) : null;
  const strengths = [...mastery].sort((a, b) => b.mastery - a.mastery).slice(0, 3);
  const growth = [...mastery].sort((a, b) => a.mastery - b.mastery).slice(0, 3);
  return (
    <>
      <PageHeader title={inst?.kind === "college" ? "Student progress report" : "Holistic Progress Card"} subtitle="Draft remarks with AI, review, then print or save as PDF."
        actions={<><ActionButton action={draftRemarks.bind(null, id)} pending="Drafting…">{data.remarks ? "Redraft remarks" : "Draft remarks with AI"}</ActionButton><PrintButton /></>} />
      <div className="card mx-auto max-w-4xl p-8">
        <div className="mb-6 flex items-start justify-between border-b-2 border-slate-800 pb-4">
          <div>
            <div className="text-xl font-bold">{inst?.name}</div>
            <div className="text-sm text-slate-600">{ctx.branch} · {inst?.board} · Academic year 2026-27</div>
          </div>
          <div className="text-right text-sm">
            <div className="font-semibold">{inst?.kind === "college" ? "Progress Report" : "Holistic Progress Card (NEP 2020)"}</div>
            <div className="text-slate-600">Term 1 (mid-term)</div>
          </div>
        </div>
        <div className="mb-6 grid grid-cols-2 gap-x-8 gap-y-1 text-sm sm:grid-cols-4">
          <div><span className="text-slate-500">Name</span><div className="font-semibold">{ctx.name}</div></div>
          <div><span className="text-slate-500">Class</span><div className="font-semibold">{ctx.section}</div></div>
          <div><span className="text-slate-500">Roll no.</span><div className="font-semibold">{ctx.roll_no}</div></div>
          <div><span className="text-slate-500">Attendance (30 days)</span><div className="font-semibold">{pct(attPct)} ({att?.present ?? 0}/{att?.days ?? 0})</div></div>
        </div>
        <h3 className="mb-2 font-semibold">Part A: Scholastic progress (competency-based)</h3>
        {subjects.map((s) => {
          const avg = Math.round(s.rows.reduce((a, r) => a + r.mastery, 0) / s.rows.length);
          return (
            <table key={s.name} className="mb-4 w-full border-collapse text-sm">
              <thead><tr className="bg-slate-100"><th className="border border-slate-300 px-2 py-1 text-left">{s.name}: overall {avg}% · {band(avg)[0]}</th><th className="w-20 border border-slate-300 px-2 py-1">Mastery</th><th className="w-32 border border-slate-300 px-2 py-1">Level</th></tr></thead>
              <tbody>
                {s.rows.map((r) => (
                  <tr key={r.topic_id}><td className="border border-slate-300 px-2 py-1">{r.chapter} › {r.topic}</td><td className="border border-slate-300 px-2 py-1 text-center tabular-nums">{r.mastery}%</td><td className="border border-slate-300 px-2 py-1 text-center">{band(r.mastery)[0]}</td></tr>
                ))}
              </tbody>
            </table>
          );
        })}
        <h3 className="mb-2 mt-6 font-semibold">Part B: Learning profile</h3>
        <div className="grid gap-4 text-sm sm:grid-cols-3">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3"><div className="font-semibold text-emerald-900">Strengths</div><ul className="mt-1 list-disc pl-5">{strengths.map((s) => <li key={s.topic_id}>{s.topic}</li>)}</ul></div>
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3"><div className="font-semibold text-amber-900">Areas for growth</div><ul className="mt-1 list-disc pl-5">{growth.map((s) => <li key={s.topic_id}>{s.topic}</li>)}</ul></div>
          <div className="rounded-lg border border-slate-200 p-3"><div className="font-semibold">Self-directed learning</div><p className="mt-1">{data.practice} adaptive-practice questions attempted independently.</p></div>
        </div>
        <h3 className="mb-2 mt-6 font-semibold">Part C: Teacher&apos;s remarks</h3>
        <div className="min-h-24 rounded-lg border border-slate-300 p-3 text-sm">
          {data.remarks ? <Markdown text={data.remarks} /> : <span className="text-slate-400">Click “Draft remarks with AI” to generate a first draft from this data.</span>}
        </div>
        <div className="mt-6 grid grid-cols-1 gap-4 text-xs text-slate-500 sm:grid-cols-3">
          <div className="border-t border-slate-400 pt-1">Class teacher</div>
          <div className="border-t border-slate-400 pt-1">Principal</div>
          <div className="border-t border-slate-400 pt-1">Parent / guardian</div>
        </div>
        <p className="mt-4 text-xs text-slate-500">Levels: Beginner &lt; 45% · Developing 45–64% · Proficient 65–84% · Advanced ≥ 85% sub-topic mastery.</p>
      </div>
    </>
  );
}
