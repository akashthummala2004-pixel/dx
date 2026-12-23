import { requireUser, db } from "@/lib/auth";
import { EVENT_KINDS, todayIST } from "@/lib/school";
import { Card, Empty, PageHeader } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { ActionForm, Submit } from "@/components/form-bits";
import { addEvent, deleteEvent } from "./actions";

type Ev = { id: string | null; kind: string; title: string; description: string | null; start_date: string; end_date: string; branch: string | null; branch_id: string | null };

export default async function Calendar({ searchParams }: { searchParams: Promise<{ past?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const past = sp.past === "1";
  const today = todayIST();
  const data = await db(u, async (tx) => {
    // which branches this person belongs to
    const branches = u.role === "parent"
      ? (await tx.q<{ id: string }>("select distinct s.branch_id as id from student_profiles sp join sections s on s.id = sp.section_id where sp.guardian_id = $1", [u.id])).map((r) => r.id)
      : u.role === "student" ? (await tx.q<{ id: string }>("select s.branch_id as id from student_profiles sp join sections s on s.id = sp.section_id where sp.user_id = $1", [u.id])).map((r) => r.id)
      : u.role === "management" ? null : [u.branchId].filter(Boolean) as string[];
    const audiences = u.role === "parent" || u.role === "student" ? ["all", "parents"] : ["all", "staff", "parents"];
    const events = await tx.q<Ev>(
      `select e.id, e.kind, e.title, e.description, to_char(e.start_date, 'YYYY-MM-DD') as start_date, to_char(e.end_date, 'YYYY-MM-DD') as end_date, b.name as branch, e.branch_id
       from school_events e left join branches b on b.id = e.branch_id
       where e.audience = any($1::text[]) and ($2::uuid[] is null or e.branch_id is null or e.branch_id = any($2::uuid[]))
         and case when $3 then e.end_date < $4::date else e.end_date >= $4::date end
       union all
       select null, 'exam', x.name, null, to_char(x.s, 'YYYY-MM-DD'), to_char(x.e, 'YYYY-MM-DD'), x.branch, x.branch_id
       from (select e.name, b.name as branch, e.branch_id,
                    coalesce(e.start_date, (select min(p.exam_date) from exam_papers p where p.exam_id = e.id)) as s,
                    coalesce(e.end_date, e.start_date, (select max(p.exam_date) from exam_papers p where p.exam_id = e.id)) as e
             from exams e left join branches b on b.id = e.branch_id
             where ($2::uuid[] is null or e.branch_id is null or e.branch_id = any($2::uuid[]))) x
       where x.s is not null and case when $3 then x.e < $4::date else x.e >= $4::date end
       order by 5 ${past ? "desc" : "asc"} limit 200`, [audiences, branches, past, today]);
    const allBranches = u.role === "management" ? await tx.q<{ id: string; name: string }>("select id, name from branches order by name") : [];
    return { events, allBranches };
  });
  const admin = u.role === "management" || u.role === "principal";
  const months = new Map<string, Ev[]>();
  for (const e of data.events) {
    const k = new Date(e.start_date).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
    months.set(k, [...(months.get(k) ?? []), e]);
  }
  const fmt = (d: string) => new Date(d).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
  return (
    <>
      <PageHeader title="School calendar" subtitle="Holidays, examinations, events and parent-teacher meetings."
        actions={<a href={past ? "/app/calendar" : "/app/calendar?past=1"} className="btn-secondary">{past ? "Upcoming" : "Past events"}</a>} />
      <div className="grid gap-4 xl:grid-cols-3">
        <div className={`grid content-start gap-4 ${admin ? "xl:col-span-2" : "xl:col-span-3"}`}>
          {months.size === 0 ? <Empty title={past ? "Nothing in the past." : "Nothing coming up."} /> : [...months.entries()].map(([m, evs]) => (
            <Card key={m} title={m}>
              <ul className="divide-y divide-slate-100">
                {evs.map((e, i) => (
                  <li key={e.id ?? `x${i}`} className="flex items-start gap-3 py-2.5">
                    <div className="w-28 shrink-0 text-sm font-medium">{fmt(e.start_date)}{e.end_date !== e.start_date && <div className="text-xs font-normal text-slate-500">to {fmt(e.end_date)}</div>}</div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{e.title}</span><span className={`rounded-md px-1.5 py-0.5 text-xs font-medium ${EVENT_KINDS[e.kind]?.tone}`}>{EVENT_KINDS[e.kind]?.label}</span></div>
                      {e.description && <div className="text-sm text-slate-600">{e.description}</div>}
                      {e.branch && <div className="text-xs text-slate-500">{e.branch}</div>}
                    </div>
                    {admin && e.id && (u.role === "management" || e.branch_id === u.branchId) && <ActionButton action={deleteEvent.bind(null, e.id)} className="btn-ghost !py-1 text-xs" confirm={`Remove “${e.title}”?`}>Remove</ActionButton>}
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
        {admin && (
          <Card title="Add to calendar" className="content-start self-start">
            <ActionForm action={addEvent} className="grid gap-2">
              <select name="kind" className="input">{Object.entries(EVENT_KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
              <input name="title" required className="input" placeholder="e.g. Sankranti holidays" />
              <div className="grid grid-cols-2 gap-2">
                <div><label className="label">From</label><input name="start_date" type="date" required className="input" /></div>
                <div><label className="label">To</label><input name="end_date" type="date" className="input" /></div>
              </div>
              <textarea name="description" rows={2} className="input" placeholder="Details (optional)" />
              <select name="audience" className="input"><option value="all">Everyone</option><option value="parents">Parents</option><option value="staff">Staff only</option></select>
              {u.role === "management" && <select name="branch_id" className="input"><option value="">All branches</option>{data.allBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="notify" /> Notify parents now</label>
              <Submit>Add</Submit>
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
