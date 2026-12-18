import Link from "next/link";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { Card, Empty, PageHeader, Stat } from "@/components/ui";
import { ActionForm, Submit } from "@/components/form-bits";
import { saveAttendance } from "./actions";

export default async function Attendance({ searchParams }: { searchParams: Promise<{ section?: string; date?: string }> }) {
  const u = await requireUser("teacher", "hod", "principal");
  const sp = await searchParams;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? "") ? sp.date! : new Date().toISOString().slice(0, 10);
  const data = await db(u, async (tx) => {
    const ids = await visibleSectionIds(u, tx);
    const sections = await tx.q<{ id: string; label: string }>(
      "select s.id, s.grade || ' ' || s.name || ' · ' || b.name as label from sections s join branches b on b.id = s.branch_id where s.id = any($1::uuid[]) order by b.name, s.grade, s.name", [ids]);
    const sectionId = sections.find((s) => s.id === sp.section)?.id ?? sections[0]?.id;
    if (!sectionId) return null;
    const roster = await tx.q<{ id: string; name: string; roll_no: string; status: string | null; pct: number | null; absents: number }>(
      `select u.id, u.name, sp.roll_no, a.status,
              (select round(100 * avg(case when x.status = 'absent' then 0 else 1 end)) from attendance x where x.student_id = u.id and x.date >= $2::date - 30)::int as pct,
              (select count(*) from attendance x where x.student_id = u.id and x.status = 'absent' and x.date >= $2::date - 30)::int as absents
       from student_profiles sp join users u on u.id = sp.user_id
       left join attendance a on a.student_id = u.id and a.date = $2::date
       where sp.section_id = $1 order by sp.roll_no`, [sectionId, date]);
    return { sections, sectionId, roster };
  });
  if (!data) return <Empty title="No sections assigned." />;
  const marked = data.roster.some((r) => r.status);
  const avg = data.roster.length ? Math.round(data.roster.reduce((s, r) => s + (r.pct ?? 100), 0) / data.roster.length) : null;
  return (
    <>
      <PageHeader title="Attendance" subtitle="Absentees' parents get an instant WhatsApp alert in their preferred language." />
      <form className="no-print mb-4 flex flex-wrap items-end gap-2">
        <div><label className="label">Section</label>
          <select name="section" defaultValue={data.sectionId} className="input">{data.sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
        <div><label className="label">Date</label><input type="date" name="date" defaultValue={date} className="input" /></div>
        <button className="btn-secondary">Load</button>
      </form>
      <div className="mb-4 grid grid-cols-3 gap-3">
        <Stat label="Students" value={data.roster.length} />
        <Stat label="30-day attendance" value={avg == null ? "–" : `${avg}%`} />
        <Stat label="Chronic (4+ absences)" value={data.roster.filter((r) => r.absents >= 4).length} tone={data.roster.some((r) => r.absents >= 4) ? "bad" : "good"} />
      </div>
      <Card title={`${data.sections.find((s) => s.id === data.sectionId)?.label} · ${new Date(date).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}${marked ? " (already marked: saving updates it)" : ""}`}>
        <ActionForm action={saveAttendance.bind(null, data.sectionId, date)}>
          <table className="w-full">
            <thead><tr><th className="th">Roll</th><th className="th">Student</th><th className="th">Status</th><th className="th">30-day</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {data.roster.map((r) => (
                <tr key={r.id}>
                  <td className="td w-14 tabular-nums">{r.roll_no}</td>
                  <td className="td"><Link href={`/app/students/${r.id}`} className="hover:underline">{r.name}</Link></td>
                  <td className="td">
                    <div className="flex gap-1">
                      {(["present", "absent", "late"] as const).map((s) => (
                        <label key={s} className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium ring-1 ring-slate-200 has-[:checked]:text-white ${s === "present" ? "has-[:checked]:bg-emerald-600" : s === "absent" ? "has-[:checked]:bg-red-600" : "has-[:checked]:bg-amber-500"}`}>
                          <input type="radio" name={`s_${r.id}`} value={s} defaultChecked={(r.status ?? "present") === s} className="sr-only" />{s[0].toUpperCase() + s.slice(1)}
                        </label>
                      ))}
                    </div>
                  </td>
                  <td className={`td tabular-nums ${r.absents >= 4 ? "font-semibold text-red-700" : ""}`}>{r.pct ?? "–"}%{r.absents >= 4 && " ⚠"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-4"><Submit pending="Saving & alerting parents…">Save attendance</Submit></div>
        </ActionForm>
      </Card>
    </>
  );
}
