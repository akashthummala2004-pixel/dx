import Link from "next/link";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { isKind, pctOf, REQUIRED_PCT, sectionReport, SESSION_KINDS, type SessionKind } from "@/lib/checkin";
import { Card, Empty, PageHeader } from "@/components/ui";

export default async function CheckinReport({ searchParams }: { searchParams: Promise<{ section?: string; kind?: string }> }) {
  const u = await requireUser("teacher", "hod", "principal", "management");
  const sp = await searchParams;
  const kind = isKind(sp.kind) ? sp.kind : undefined;
  const d = await db(u, async (tx) => {
    const ids = await visibleSectionIds(u, tx);
    const sections = await tx.q<{ id: string; label: string }>(
      "select id, grade || ' ' || name as label from sections where id = any($1::uuid[]) order by grade, name", [ids]);
    const section = sections.find((s) => s.id === sp.section) ?? sections[0];
    return { sections, section, report: section ? await sectionReport(tx, section.id, kind) : null };
  });
  if (!d.section || !d.report) return <><PageHeader title="Attendance report" /><Empty title="No classes to report on." /></>;
  const r = d.report;
  const tone = (p: number | null) => (p == null ? "text-slate-300" : p >= REQUIRED_PCT ? "" : p >= REQUIRED_PCT - 10 ? "bg-amber-50 text-amber-800" : "bg-red-50 text-red-700");
  const below = r.students.filter((s) => r.held && (pctOf(s.attended, r.held) ?? 0) < REQUIRED_PCT).length;
  const qs = (o: Record<string, string | undefined>) => "?" + new URLSearchParams(Object.entries({ section: d.section!.id, kind, ...o }).filter(([, v]) => v) as [string, string][]).toString();
  return (
    <>
      <PageHeader title="Attendance report" subtitle={`Classes taken with self check-in. Below ${REQUIRED_PCT}% is highlighted (shortage).`}
        actions={<><a href={`/api/export/checkin${qs({})}`} className="btn-secondary">Download CSV</a><Link href="/app/checkin" className="btn-ghost">← Class attendance</Link></>} />
      <form className="mb-4 flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm"><span className="font-medium">Class</span>
          <select name="section" defaultValue={d.section.id} className="input">{d.sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        <label className="grid gap-1 text-sm"><span className="font-medium">Class type</span>
          <select name="kind" defaultValue={kind ?? ""} className="input"><option value="">All (TR + PR + TU)</option>{(Object.keys(SESSION_KINDS) as SessionKind[]).map((k) => <option key={k} value={k}>{k} · {SESSION_KINDS[k].label}</option>)}</select></label>
        <button className="btn-secondary">Show</button>
      </form>
      <Card title={`${d.section.label} · ${r.held} classes held`} actions={r.held ? <span className={`text-sm ${below ? "text-red-700" : "text-emerald-700"}`}>{below} student{below === 1 ? "" : "s"} below {REQUIRED_PCT}%</span> : undefined}>
        {r.held === 0 ? <p className="text-sm text-slate-600">No classes have been taken with self check-in yet.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th className="th">Roll</th><th className="th">Student</th>{r.subjects.map((s) => <th key={s.id} className="th text-center">{s.name}<div className="font-normal normal-case text-slate-400">{s.held} held</div></th>)}<th className="th text-center">Overall</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {r.students.map((st) => {
                  const p = pctOf(st.attended, r.held);
                  return (
                    <tr key={st.id}>
                      <td className="td tabular-nums text-slate-500">{st.roll_no}</td>
                      <td className="td whitespace-nowrap">{st.name}</td>
                      {r.subjects.map((s) => { const a = st.cells[s.id] ?? 0, sp2 = pctOf(a, s.held); return <td key={s.id} className={`td text-center tabular-nums ${tone(sp2)}`}>{sp2}%<div className="text-[11px] opacity-70">{a}/{s.held}</div></td>; })}
                      <td className={`td text-center font-semibold tabular-nums ${tone(p)}`}>{p}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
