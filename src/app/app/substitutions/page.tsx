import Link from "next/link";
import { requireUser, db } from "@/lib/auth";
import { schoolPeriods, todayIST } from "@/lib/school";
import { Badge, Card, Empty, PageHeader, Stat, fmtDate } from "@/components/ui";
import { ActionForm, Submit } from "@/components/form-bits";
import { AdminButton } from "@/components/admin-form";
import { assignSubstitute, recordAbsence, removeSubstitute } from "./actions";

type Need = {
  section_id: string; section: string; branch_id: string; period: number; subject_id: string | null; subject: string | null;
  teacher_id: string; teacher: string; sub_id: string | null; substitute_id: string | null; substitute: string | null;
};
type Candidate = { id: string; name: string; same_subject: boolean; same_section: boolean; week_covers: number; free_periods: number };

export default async function Substitutions({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const u = await requireUser("principal", "management");
  const sp = await searchParams;
  const today = todayIST();
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  const scope = u.role === "management" ? null : u.branchId;

  const data = await db(u, async (tx) => {
    const periods = await schoolPeriods(tx);
    const away = await tx.q<{ id: string; name: string; reason: string }>(
      `select s.id, s.name, l.reason from staff_leave l join users s on s.id = l.staff_id
       where l.status = 'approved' and $1::date between l.from_date and l.to_date and ($2::uuid is null or s.branch_id = $2) order by s.name`, [date, scope]);
    const staff = await tx.q<{ id: string; name: string }>(
      "select id, name from users where active and role in ('teacher','hod') and ($1::uuid is null or branch_id = $1) order by name", [scope]);
    if (dow === 0) return { periods, away, staff, needs: [] as Need[], candidates: new Map<string, Candidate[]>() };
    const needs = await tx.q<Need>(
      `select t.section_id, s.grade || ' ' || s.name as section, s.branch_id, t.period, t.subject_id, sub.name as subject, t.teacher_id, tu.name as teacher,
              x.id as sub_id, x.substitute_id, xu.name as substitute
       from timetable_slots t join sections s on s.id = t.section_id join users tu on tu.id = t.teacher_id left join subjects sub on sub.id = t.subject_id
       left join substitutions x on x.date = $1::date and x.section_id = t.section_id and x.period = t.period left join users xu on xu.id = x.substitute_id
       where t.day = $2 and ($3::uuid is null or s.branch_id = $3)
         and exists (select 1 from staff_leave l where l.staff_id = t.teacher_id and l.status = 'approved' and $1::date between l.from_date and l.to_date)
       order by t.period, s.grade, s.name`, [date, dow, scope]);
    // free teachers per period, best first: same subject, knows the class, fewest covers this week, lightest day
    const candidates = new Map<string, Candidate[]>();
    for (const period of [...new Set(needs.map((n) => n.period))]) {
      const branchIds = [...new Set(needs.filter((n) => n.period === period).map((n) => n.branch_id))];
      const rows = await tx.q<Candidate & { branch_id: string; subjects: string[]; sections: string[] }>(
        `select u.id, u.name, u.branch_id,
                coalesce(array_agg(distinct ta.subject_id::text) filter (where ta.subject_id is not null), '{}') as subjects,
                coalesce(array_agg(distinct ta.section_id::text) filter (where ta.section_id is not null), '{}') as sections,
                (select count(*)::int from substitutions x where x.substitute_id = u.id and x.date between $1::date - 6 and $1::date + 6) as week_covers,
                ($4::int - (select count(*)::int from timetable_slots t where t.teacher_id = u.id and t.day = $2)) as free_periods
         from users u left join teacher_assignments ta on ta.teacher_id = u.id
         where u.active and u.role in ('teacher','hod') and u.branch_id = any($5::uuid[])
           and not exists (select 1 from staff_leave l where l.staff_id = u.id and l.status = 'approved' and $1::date between l.from_date and l.to_date)
           and not exists (select 1 from timetable_slots t where t.teacher_id = u.id and t.day = $2 and t.period = $3)
         group by u.id, u.name, u.branch_id`, [date, dow, period, periods.length, branchIds]);
      const busy = new Map((await tx.q<{ substitute_id: string; section_id: string }>("select substitute_id, section_id from substitutions where date = $1 and period = $2", [date, period])).map((b) => [b.substitute_id, b.section_id]));
      for (const n of needs.filter((x) => x.period === period)) {
        const list = rows
          .filter((r) => r.branch_id === n.branch_id && (!busy.has(r.id) || busy.get(r.id) === n.section_id))
          .map((r) => ({ id: r.id, name: r.name, week_covers: r.week_covers, free_periods: r.free_periods, same_subject: !!n.subject_id && r.subjects.includes(n.subject_id), same_section: r.sections.includes(n.section_id) }))
          .sort((a, b) => Number(b.same_subject) - Number(a.same_subject) || Number(b.same_section) - Number(a.same_section) || a.week_covers - b.week_covers || b.free_periods - a.free_periods || a.name.localeCompare(b.name));
        candidates.set(`${n.section_id}:${period}`, list);
      }
    }
    return { periods, away, staff, needs, candidates };
  });

  const covered = data.needs.filter((n) => n.substitute_id).length;
  const shift = (d: number) => new Date(Date.parse(`${date}T12:00:00Z`) + d * 864e5).toISOString().slice(0, 10);
  const label = (p: number) => { const x = data.periods[p - 1]; return x ? `Period ${x.label} · ${x.start}–${x.end}` : `Period ${p}`; };
  const awayIds = new Set(data.away.map((a) => a.id));

  return (
    <>
      <PageHeader title="Substitutions" subtitle="Classes whose teacher is on leave, with free teachers suggested for each period." actions={<Link href="/app/staff-leave" className="btn-secondary">Staff leave</Link>} />
      <div className="no-print mb-4 flex flex-wrap items-end gap-2">
        <Link href={`/app/substitutions?date=${shift(-1)}`} className="btn-secondary">←</Link>
        <form className="flex gap-2"><input type="date" name="date" defaultValue={date} className="input" /><button className="btn-secondary">Show</button></form>
        <Link href={`/app/substitutions?date=${shift(1)}`} className="btn-secondary">→</Link>
        {date !== today && <Link href="/app/substitutions" className="btn-ghost">Today</Link>}
        <span className="ml-auto text-sm text-slate-600">{new Date(`${date}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}</span>
      </div>

      {dow === 0 ? <Empty title="Sunday: no classes." /> : (
        <>
          <div className="mb-4 grid grid-cols-3 gap-3">
            <Stat label="Teachers away" value={data.away.length} />
            <Stat label="Classes to cover" value={data.needs.length} />
            <Stat label="Still without cover" value={data.needs.length - covered} tone={data.needs.length - covered ? "bad" : "good"} />
          </div>
          <div className="grid gap-4 xl:grid-cols-3">
            <div className="grid min-w-0 content-start gap-4 xl:col-span-2">
              {data.needs.length === 0 ? (
                <Card><p className="text-sm text-slate-600">{data.away.length ? "The teachers on leave have no timetabled classes this day." : "No teacher is on leave this day. If someone is absent without applying, record it on the right."}</p></Card>
              ) : data.needs.map((n) => {
                const list = data.candidates.get(`${n.section_id}:${n.period}`) ?? [];
                return (
                  <Card key={`${n.section_id}:${n.period}`} title={<span className="flex flex-wrap items-center gap-2">{label(n.period)} <span className="font-normal text-slate-600">· {n.section}{n.subject ? ` · ${n.subject}` : ""}</span></span>}
                    actions={n.substitute ? <Badge tone="green">Covered</Badge> : <Badge tone="red">Needs cover</Badge>}>
                    <p className="text-sm text-slate-600">Usual teacher: {n.teacher} (on leave)</p>
                    {n.substitute ? (
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                        <span>Cover: <b>{n.substitute}</b></span>
                        {date >= today && <AdminButton action={removeSubstitute.bind(null, n.sub_id!)} confirm={`Remove ${n.substitute} from this class?`}>Change</AdminButton>}
                      </div>
                    ) : date < today ? <p className="mt-2 text-sm text-slate-500">No cover was arranged.</p> : list.length === 0 ? (
                      <p className="mt-2 text-sm text-amber-800">No teacher in this branch is free this period. Combine the class with another section or use a free-period activity.</p>
                    ) : (
                      <ActionForm action={assignSubstitute} className="mt-2 grid gap-2 sm:flex sm:flex-wrap sm:items-start">
                        <input type="hidden" name="date" value={date} /><input type="hidden" name="section_id" value={n.section_id} /><input type="hidden" name="period" value={n.period} />
                        <select name="substitute_id" className="input sm:w-80" defaultValue={list[0].id}>
                          {list.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}{c.same_subject ? " · teaches this subject" : c.same_section ? " · knows this class" : ""} · {c.week_covers} cover{c.week_covers === 1 ? "" : "s"} this week
                            </option>
                          ))}
                        </select>
                        <input name="note" placeholder="Note, e.g. revise chapter 4" className="input sm:w-56" />
                        <Submit>Assign</Submit>
                      </ActionForm>
                    )}
                  </Card>
                );
              })}
            </div>
            <div className="grid min-w-0 content-start gap-4">
              <Card title="Away this day">
                {data.away.length === 0 ? <p className="text-sm text-slate-600">Everyone is in.</p> : (
                  <ul className="grid gap-1.5 text-sm">{data.away.map((a) => <li key={a.id}><b>{a.name}</b> <span className="text-slate-500">· {a.reason}</span></li>)}</ul>
                )}
              </Card>
              {date >= today && (
                <Card title="Teacher absent without leave?">
                  <ActionForm action={recordAbsence} className="grid gap-2">
                    <input type="hidden" name="date" value={date} />
                    <select name="staff_id" className="input">{data.staff.filter((s) => !awayIds.has(s.id)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
                    <input name="reason" placeholder="Reason (optional)" className="input" />
                    <Submit className="btn-secondary">Mark absent for {date === today ? "today" : fmtDate(date)}</Submit>
                  </ActionForm>
                </Card>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}
