import Link from "next/link";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { visionProvider } from "@/lib/ai";
import { Card, Empty, Notice, PageHeader, Stat, Tabs } from "@/components/ui";
import { ActionForm, Submit } from "@/components/form-bits";
import { saveAttendance, scanRegister } from "./actions";

type SP = { section?: string; date?: string; view?: string; month?: string; scan?: string; absent?: string; late?: string; note?: string };

export default async function Attendance({ searchParams }: { searchParams: Promise<SP> }) {
  const u = await requireUser("teacher", "hod", "principal");
  const sp = await searchParams;
  const today = new Date().toISOString().slice(0, 10);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? "") ? sp.date! : today;
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : date.slice(0, 7);
  const view = sp.view === "register" ? "register" : "day";
  const sections = await db(u, async (tx) => {
    const ids = await visibleSectionIds(u, tx);
    return tx.q<{ id: string; label: string }>(
      "select s.id, s.grade || ' ' || s.name || ' · ' || b.name as label from sections s join branches b on b.id = s.branch_id where s.id = any($1::uuid[]) order by b.name, s.grade, s.name", [ids]);
  });
  const sectionId = sections.find((s) => s.id === sp.section)?.id ?? sections[0]?.id;
  if (!sectionId) return <Empty title="No sections assigned." />;
  const label = sections.find((s) => s.id === sectionId)!.label;
  const tab = (v: string) => `/app/attendance?section=${sectionId}&${v === "register" ? `view=register&month=${month}` : `date=${date}`}`;
  return (
    <>
      <PageHeader title="Attendance" subtitle="Mark on screen or from a photo of the paper register. Absentees' parents get an instant WhatsApp alert in their own language." />
      <form className="no-print mb-4 flex flex-wrap items-end gap-2">
        {view === "register" && <input type="hidden" name="view" value="register" />}
        <div><label className="label">Section</label>
          <select name="section" defaultValue={sectionId} className="input">{sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
        {view === "register"
          ? <div><label className="label">Month</label><input type="month" name="month" defaultValue={month} className="input" /></div>
          : <div><label className="label">Date</label><input type="date" name="date" defaultValue={date} className="input" /></div>}
        <button className="btn-secondary">Load</button>
      </form>
      <Tabs active={view} items={[{ key: "day", label: "Mark a day", href: tab("day") }, { key: "register", label: "Monthly register", href: tab("register") }]} />
      {view === "register" ? <Register sectionId={sectionId} label={label} month={month} /> : <Day sectionId={sectionId} label={label} date={date} sp={sp} />}
    </>
  );
}

async function Day({ sectionId, label, date, sp }: { sectionId: string; label: string; date: string; sp: SP }) {
  const u = await requireUser("teacher", "hod", "principal");
  const roster = await db(u, (tx) => tx.q<{ id: string; name: string; roll_no: string; status: string | null; pct: number | null; absents: number; leave: string | null }>(
    `select u.id, u.name, sp.roll_no, a.status,
            (select l.reason from leave_requests l where l.student_id = u.id and l.status = 'approved' and $2::date between l.from_date and l.to_date limit 1) as leave,
            (select round(100 * avg(case when x.status = 'absent' then 0 else 1 end)) from attendance x where x.student_id = u.id and x.date >= $2::date - 30)::int as pct,
            (select count(*) from attendance x where x.student_id = u.id and x.status = 'absent' and x.date >= $2::date - 30)::int as absents
     from student_profiles sp join users u on u.id = sp.user_id
     left join attendance a on a.student_id = u.id and a.date = $2::date
     where sp.section_id = $1 and u.active order by sp.roll_no`, [sectionId, date]));
  const scanned = !!sp.scan && sp.section === sectionId && sp.date === date;
  const sAbsent = new Set(scanned ? (sp.absent ?? "").split(",").filter(Boolean) : []);
  const sLate = new Set(scanned ? (sp.late ?? "").split(",").filter(Boolean) : []);
  const initial = (r: (typeof roster)[number]) => scanned ? (sAbsent.has(r.roll_no) ? "absent" : sLate.has(r.roll_no) ? "late" : "present") : r.status ?? "present";
  const marked = roster.some((r) => r.status);
  const avg = roster.length ? Math.round(roster.reduce((s, r) => s + (r.pct ?? 100), 0) / roster.length) : null;
  return (
    <>
      <div className="mb-4 grid grid-cols-3 gap-3">
        <Stat label="Students" value={roster.length} />
        <Stat label="30-day attendance" value={avg == null ? "–" : `${avg}%`} />
        <Stat label="Chronic (4+ absences)" value={roster.filter((r) => r.absents >= 4).length} tone={roster.some((r) => r.absents >= 4) ? "bad" : "good"} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          {scanned && (
            <div className="mb-3"><Notice tone={sp.scan === "low" ? "amber" : "blue"}>
              Pre-filled from the register photo: {sAbsent.size} absent, {sLate.size} late ({sp.scan} confidence).{sp.note ? ` ${sp.note}` : ""} <b>Check each row, then press Save.</b> Nothing is saved or sent until you do.
            </Notice></div>
          )}
          <Card title={`${label} · ${new Date(date).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}${marked ? " (already marked: saving updates it)" : ""}`}>
            <ActionForm key={`${date}|${sp.scan ?? ""}|${sp.absent ?? ""}|${sp.late ?? ""}`} action={saveAttendance.bind(null, sectionId, date)}>
              <table className="w-full">
                <thead><tr><th className="th">Roll</th><th className="th">Student</th><th className="th">Status</th><th className="th">30-day</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {roster.map((r) => (
                    <tr key={r.id} className={scanned && initial(r) !== "present" ? "bg-accent-100/40" : ""}>
                      <td className="td w-14 tabular-nums">{r.roll_no}</td>
                      <td className="td"><Link href={`/app/students/${r.id}`} className="hover:underline">{r.name}</Link>{r.leave && <span className="ml-2 rounded-md bg-violet-50 px-1.5 py-0.5 text-xs font-medium text-violet-700" title={r.leave}>on leave</span>}</td>
                      <td className="td">
                        <div className="flex gap-1">
                          {(["present", "absent", "late"] as const).map((s) => (
                            <label key={s} className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium ring-1 ring-slate-200 has-[:checked]:text-white ${s === "present" ? "has-[:checked]:bg-emerald-600" : s === "absent" ? "has-[:checked]:bg-red-600" : "has-[:checked]:bg-amber-500"}`}>
                              <input type="radio" name={`s_${r.id}`} value={s} defaultChecked={initial(r) === s} className="sr-only" />{s[0].toUpperCase() + s.slice(1)}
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
        </div>
        <Card title="From the paper register" className="content-start self-start">
          <ActionForm action={scanRegister.bind(null, sectionId, date)} className="grid gap-2">
            <p className="text-sm text-slate-600">Take a photo of today&apos;s register page, or of a written list of absentees. We&apos;ll pre-fill the sheet for you to check.</p>
            <input type="file" name="file" accept="image/jpeg,image/png,image/webp" className="input" />
            <Submit className="btn-secondary" pending="Reading the register…">Read photo</Submit>
            {!visionProvider() && <p className="text-xs text-amber-700">Needs an AI provider with vision (GEMINI_API_KEY).</p>}
          </ActionForm>
        </Card>
      </div>
    </>
  );
}

async function Register({ sectionId, label, month }: { sectionId: string; label: string; month: string }) {
  const u = await requireUser("teacher", "hod", "principal");
  const [y, m] = month.split("-").map(Number);
  const days = new Date(y, m, 0).getDate();
  const data = await db(u, async (tx) => {
    const students = await tx.q<{ id: string; name: string; roll_no: string }>(
      "select u.id, u.name, sp.roll_no from student_profiles sp join users u on u.id = sp.user_id where sp.section_id = $1 and u.active order by sp.roll_no", [sectionId]);
    const marks = await tx.q<{ student_id: string; d: number; status: string }>(
      `select student_id, extract(day from date)::int as d, status from attendance
       where section_id = $1 and date >= $2::date and date < ($2::date + interval '1 month')`, [sectionId, `${month}-01`]);
    return { students, marks };
  });
  const grid = new Map(data.marks.map((x) => [`${x.student_id}|${x.d}`, x.status]));
  const workDays = [...new Set(data.marks.map((x) => x.d))];
  const short = (s?: string) => (s === "present" ? "P" : s === "absent" ? "A" : s === "late" ? "L" : "");
  const tone = (s?: string) => (s === "absent" ? "bg-red-100 text-red-800 font-semibold" : s === "late" ? "bg-amber-100 text-amber-800" : s === "present" ? "text-emerald-700" : "text-slate-300");
  return (
    <Card title={`${label} · ${new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" })} · ${workDays.length} days marked`}
      actions={<a href={`/api/export/attendance?section=${sectionId}&month=${month}`} className="btn-secondary !py-1">Download CSV</a>}>
      {data.students.length === 0 ? <Empty title="No students in this section." /> : (
        <div className="overflow-x-auto">
          <table className="text-xs">
            <thead>
              <tr>
                <th className="th sticky left-0 bg-white">Student</th>
                {Array.from({ length: days }, (_, i) => <th key={i} className={`px-1 py-1 text-center font-medium ${new Date(y, m - 1, i + 1).getDay() === 0 ? "text-slate-300" : "text-slate-500"}`}>{i + 1}</th>)}
                <th className="th text-right">%</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.students.map((s) => {
                const vals = workDays.map((d) => grid.get(`${s.id}|${d}`)).filter(Boolean);
                const pct = vals.length ? Math.round((100 * vals.filter((v) => v !== "absent").length) / vals.length) : null;
                return (
                  <tr key={s.id}>
                    <td className="sticky left-0 whitespace-nowrap bg-white py-1 pr-3"><span className="tabular-nums text-slate-500">{s.roll_no}</span> {s.name}</td>
                    {Array.from({ length: days }, (_, i) => { const st = grid.get(`${s.id}|${i + 1}`); return <td key={i} className={`h-6 w-6 text-center ${tone(st)}`}>{short(st) || "·"}</td>; })}
                    <td className={`py-1 pl-2 text-right tabular-nums ${pct != null && pct < 75 ? "font-semibold text-red-700" : ""}`}>{pct ?? "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-slate-500">P present · A absent · L late. Below 75% is highlighted (the usual board eligibility line).</p>
        </div>
      )}
    </Card>
  );
}
