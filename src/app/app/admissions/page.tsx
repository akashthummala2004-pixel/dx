import Link from "next/link";
import { requireUser, db } from "@/lib/auth";
import { adminBranch } from "@/lib/people";
import { todayIST } from "@/lib/school";
import { ENQUIRY_SOURCE, ENQUIRY_STATUS, OPEN_STATUSES, academicYearStart, isEnquiryStatus, type EnquiryStatus } from "@/lib/admissions";
import { Badge, Card, Notice, PageHeader, Stat, fmtDate } from "@/components/ui";
import { ActionForm, Submit } from "@/components/form-bits";
import { addEnquiry } from "./actions";

type Row = {
  id: string; student_name: string; grade: string | null; parent_name: string | null; phone: string | null; email: string | null;
  source: keyof typeof ENQUIRY_SOURCE; status: EnquiryStatus; next_follow_up: string | null; created_at: string; branch: string | null; last_note: string | null;
};

export default async function Admissions({ searchParams }: { searchParams: Promise<{ stage?: string; q?: string; deleted?: string }> }) {
  const u = await requireUser("management", "principal");
  const sp = await searchParams;
  const stage = sp.stage === "all" || sp.stage === "due" || (sp.stage && isEnquiryStatus(sp.stage)) ? sp.stage : "open";
  const q = sp.q?.trim() || null;
  const today = todayIST();
  const yearStart = academicYearStart(today);
  const scope = adminBranch(u);
  const data = await db(u, async (tx) => {
    const where = "($1::uuid is null or e.branch_id = $1 or e.branch_id is null)";
    const counts = await tx.q<{ status: EnquiryStatus; n: number }>(`select status, count(*)::int as n from enquiries e where ${where} group by status`, [scope]);
    const due = await tx.one<{ n: number }>(`select count(*)::int as n from enquiries e where ${where} and status in ('new','contacted','visit','applied') and next_follow_up <= $2`, [scope, today]);
    const year = await tx.one<{ total: number; admitted: number }>(
      `select count(*)::int as total, count(*) filter (where status = 'admitted')::int as admitted from enquiries e where ${where} and created_at >= $2::date`, [scope, yearStart]);
    const sources = await tx.q<{ source: keyof typeof ENQUIRY_SOURCE; total: number; admitted: number }>(
      `select source, count(*)::int as total, count(*) filter (where status = 'admitted')::int as admitted from enquiries e where ${where} and created_at >= $2::date group by source order by total desc`, [scope, yearStart]);
    const rows = await tx.q<Row>(
      `select e.id, e.student_name, e.grade, e.parent_name, e.phone, e.email, e.source, e.status, to_char(e.next_follow_up, 'YYYY-MM-DD') as next_follow_up, e.created_at, b.name as branch,
              (select body from enquiry_activity a where a.enquiry_id = e.id order by created_at desc limit 1) as last_note
       from enquiries e left join branches b on b.id = e.branch_id
       where ${where}
         and (case $2 when 'open' then e.status in ('new','contacted','visit','applied')
                      when 'due' then e.status in ('new','contacted','visit','applied') and e.next_follow_up <= $3::date
                      when 'all' then true else e.status = $2 end)
         and ($4::text is null or e.student_name ilike '%' || $4 || '%' or e.parent_name ilike '%' || $4 || '%' or e.phone like '%' || $4 || '%')
       order by (e.next_follow_up is null), e.next_follow_up, e.created_at desc limit 300`, [scope, stage, today, q]);
    const branches = scope ? [] : await tx.q<{ id: string; name: string }>("select id, name from branches order by name");
    const grades = await tx.q<{ grade: string }>("select distinct grade from sections order by grade");
    return { counts, due: due?.n ?? 0, year: year!, sources, rows, branches, grades };
  });
  const count = (s: EnquiryStatus) => data.counts.find((c) => c.status === s)?.n ?? 0;
  const open = OPEN_STATUSES.reduce((a, s) => a + count(s), 0);
  const conv = data.year.total ? Math.round((100 * data.year.admitted) / data.year.total) : null;
  const chip = (key: string, label: string, n: number) => (
    <Link key={key} href={`/app/admissions?stage=${key}`} className={`whitespace-nowrap rounded-full px-3 py-1 text-sm ${stage === key ? "bg-brand-700 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"}`}>
      {label} <span className="opacity-70">{n}</span>
    </Link>
  );

  return (
    <>
      <PageHeader title="Admissions" subtitle="Every enquiry from first call to admission. Set a follow-up date so no parent is forgotten." />
      {sp.deleted && <div className="mb-4"><Notice tone="green">Enquiry deleted.</Notice></div>}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Open enquiries" value={open} />
        <Stat label="Follow-ups due" value={data.due} hint="today or overdue" tone={data.due ? "warn" : "default"} />
        <Stat label="Admitted this year" value={data.year.admitted} hint={`since ${fmtDate(yearStart)}`} tone="good" />
        <Stat label="Conversion" value={conv == null ? "–" : `${conv}%`} hint={`${data.year.admitted} of ${data.year.total} enquiries this year`} />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="grid min-w-0 content-start gap-4 xl:col-span-2">
          <div className="flex gap-2 overflow-x-auto pb-1">
            {chip("due", "Follow up now", data.due)}
            {chip("open", "All open", open)}
            {(Object.keys(ENQUIRY_STATUS) as EnquiryStatus[]).map((s) => chip(s, ENQUIRY_STATUS[s].label, count(s)))}
            {chip("all", "Everything", data.counts.reduce((a, c) => a + c.n, 0))}
          </div>
          <form className="flex gap-2">
            <input type="hidden" name="stage" value={stage} />
            <input name="q" defaultValue={q ?? ""} placeholder="Search student, parent or mobile" className="input" />
            <button className="btn-secondary">Search</button>
          </form>
          <Card>
            {data.rows.length === 0 ? <p className="text-sm text-slate-600">No enquiries here{stage === "due" ? ": every follow-up is up to date" : ""}.</p> : (
              <ul className="divide-y divide-slate-100">
                {data.rows.map((e) => {
                  const overdue = e.next_follow_up && e.next_follow_up < today && OPEN_STATUSES.includes(e.status);
                  const isToday = e.next_follow_up === today && OPEN_STATUSES.includes(e.status);
                  return (
                    <li key={e.id} className="py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/app/admissions/${e.id}`} className="font-semibold text-brand-800 hover:underline">{e.student_name}</Link>
                        {e.grade && <span className="text-sm text-slate-500">Class {e.grade}</span>}
                        <Badge tone={ENQUIRY_STATUS[e.status].tone}>{ENQUIRY_STATUS[e.status].label}</Badge>
                        {overdue && <Badge tone="red">Follow-up overdue · {fmtDate(e.next_follow_up)}</Badge>}
                        {isToday && <Badge tone="amber">Follow up today</Badge>}
                        {!overdue && !isToday && e.next_follow_up && OPEN_STATUSES.includes(e.status) && <span className="text-xs text-slate-500">Next: {fmtDate(e.next_follow_up)}</span>}
                      </div>
                      <div className="mt-0.5 text-sm text-slate-600">
                        {e.parent_name ?? "Parent"} · {e.phone ? <a href={`tel:${e.phone}`} className="text-brand-700 hover:underline">{e.phone}</a> : e.email}
                        <span className="text-slate-400"> · {ENQUIRY_SOURCE[e.source]}{e.branch ? ` · ${e.branch}` : ""} · {fmtDate(e.created_at)}</span>
                      </div>
                      {e.last_note && <div className="mt-0.5 truncate text-xs text-slate-500">{e.last_note}</div>}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>

        <div className="grid min-w-0 content-start gap-4">
          <Card title="New enquiry">
            <ActionForm action={addEnquiry} className="grid gap-2">
              <input name="student_name" required placeholder="Student's name" className="input" />
              <div className="grid grid-cols-2 gap-2">
                <input name="grade" list="grades" placeholder="Class applying for" className="input" />
                <select name="source" defaultValue="walk_in" className="input">{Object.entries(ENQUIRY_SOURCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              </div>
              <datalist id="grades">{data.grades.map((g) => <option key={g.grade} value={g.grade} />)}</datalist>
              <input name="parent_name" placeholder="Parent's name" className="input" />
              <div className="grid grid-cols-2 gap-2">
                <input name="phone" inputMode="tel" placeholder="Mobile" className="input" />
                <input name="email" type="email" placeholder="Email (optional)" className="input" />
              </div>
              {data.branches.length > 1 && (
                <select name="branch_id" className="input"><option value="">Branch: not decided</option>{data.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
              )}
              <div><label className="label">Follow up on</label><input type="date" name="next_follow_up" min={today} className="input" /></div>
              <textarea name="notes" rows={2} placeholder="Notes, e.g. coming from CBSE school, needs transport" className="input" />
              <Submit>Save enquiry</Submit>
            </ActionForm>
          </Card>
          <Card title="Where admissions come from" actions={<span className="text-xs text-slate-500">this academic year</span>}>
            {data.sources.length === 0 ? <p className="text-sm text-slate-600">No enquiries yet this year.</p> : (
              <table className="w-full text-sm">
                <thead><tr><th className="th">Source</th><th className="th text-right">Enquiries</th><th className="th text-right">Admitted</th><th className="th text-right">Rate</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.sources.map((s) => (
                    <tr key={s.source}><td className="py-1.5">{ENQUIRY_SOURCE[s.source]}</td><td className="text-right">{s.total}</td><td className="text-right">{s.admitted}</td>
                      <td className="text-right font-medium">{Math.round((100 * s.admitted) / s.total)}%</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
