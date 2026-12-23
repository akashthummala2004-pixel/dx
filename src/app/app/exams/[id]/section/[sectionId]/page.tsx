import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { sectionResults } from "@/lib/results";
import { Badge, Card, PageHeader, Stat } from "@/components/ui";
import { PrintButton } from "@/components/print-button";

export default async function ResultSheet({ params }: { params: Promise<{ id: string; sectionId: string }> }) {
  const u = await requireUser("management", "principal", "hod", "teacher");
  const { id, sectionId } = await params;
  const data = await db(u, async (tx) => {
    if (!(await visibleSectionIds(u, tx)).includes(sectionId)) return null;
    const head = await tx.one<{ exam: string; section: string; status: string }>(
      "select e.name as exam, e.status, (select grade || ' ' || name from sections where id = $2) as section from exams e where e.id = $1", [id, sectionId]);
    if (!head) return null;
    return { head, ...(await sectionResults(tx, id, sectionId)) };
  });
  if (!data) notFound();
  const { head, papers, rows, summary } = data;
  return (
    <>
      <PageHeader title={`${head.exam} · ${head.section}`} subtitle="Result sheet" actions={<><Link href={u.role === "teacher" ? "/app/exams" : `/app/exams/${id}`} className="btn-ghost">← Back</Link><PrintButton /></>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Students" value={summary.students} hint={`${summary.complete} with all marks`} />
        <Stat label="Class average" value={summary.avg == null ? "–" : `${summary.avg}%`} />
        <Stat label="Pass rate" value={summary.passPct == null ? "–" : `${summary.passPct}%`} tone={(summary.passPct ?? 100) < 80 ? "warn" : "good"} />
        <Stat label="Weakest subject" value={[...summary.subjects].filter((s) => s.avg != null).sort((a, b) => a.avg! - b.avg!)[0]?.subject ?? "–"} />
      </div>
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Roll</th><th className="th">Student</th>
                {papers.map((p) => <th key={p.id} className="th text-right">{p.subject}<div className="font-normal normal-case text-slate-400">/{p.max}</div></th>)}
                <th className="th text-right">Total</th><th className="th text-right">%</th><th className="th">Grade</th><th className="th text-right">Rank</th><th className="th" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="td tabular-nums">{r.roll_no}</td>
                  <td className="td whitespace-nowrap">{r.name}</td>
                  {papers.map((p) => {
                    const c = r.cells[p.id];
                    return <td key={p.id} className={`td text-right tabular-nums ${c.marks != null && c.marks < p.pass ? "font-semibold text-red-700" : ""}`}>{c.absent ? "AB" : c.marks ?? <span className="text-slate-300">–</span>}</td>;
                  })}
                  <td className="td text-right font-semibold tabular-nums">{r.total}</td>
                  <td className="td text-right tabular-nums">{r.pct ?? "–"}</td>
                  <td className="td">{r.grade && <Badge tone={r.passed ? "blue" : "red"}>{r.grade}</Badge>}</td>
                  <td className="td text-right tabular-nums">{r.rank ?? "–"}</td>
                  <td className="td text-right"><Link href={`/app/exams/report/${r.id}`} className="no-print text-xs text-brand-700 hover:underline">Report card</Link></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 text-xs text-slate-600">
                <td className="td" colSpan={2}>Class average %</td>
                {summary.subjects.map((s) => <td key={s.id} className="td text-right tabular-nums">{s.avg ?? "–"}</td>)}
                <td className="td" colSpan={5} />
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
    </>
  );
}
