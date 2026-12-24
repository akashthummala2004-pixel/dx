import Link from "next/link";
import { requireUser, db, type User } from "@/lib/auth";
import { todayIST } from "@/lib/school";
import { academicYearStart } from "@/lib/admissions";
import { LEAVE_KINDS, QUOTA_KINDS, WORKDAYS_SQL, deciderScope, leaveQuota, leaveUsed, type LeaveKind } from "@/lib/staff-leave";
import { Badge, Card, Notice, PageHeader, Stat, fmtDate } from "@/components/ui";
import { ActionForm, Submit } from "@/components/form-bits";
import { AdminButton } from "@/components/admin-form";
import { applyStaffLeave, cancelStaffLeave, decideStaffLeave, saveLeaveQuota } from "./actions";

type Leave = { id: string; name: string; role: string; branch: string | null; kind: LeaveKind; from_date: string; to_date: string; days: number; reason: string; status: string; decision_note: string | null; decider: string | null };
const STATUS = { pending: "amber", approved: "green", rejected: "red", cancelled: "slate" } as const;
const SELECT = `select l.id, s.name, s.role, b.name as branch, l.kind, to_char(l.from_date, 'YYYY-MM-DD') as from_date, to_char(l.to_date, 'YYYY-MM-DD') as to_date,
  ${WORKDAYS_SQL} as days, l.reason, l.status, l.decision_note, d.name as decider
  from staff_leave l join users s on s.id = l.staff_id left join branches b on b.id = s.branch_id left join users d on d.id = l.decided_by`;

export default async function StaffLeave({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const u = await requireUser("teacher", "hod", "principal", "management");
  const decider = u.role === "principal" || u.role === "management";
  const { done } = await searchParams;
  return (
    <>
      <PageHeader title={decider ? "Staff leave" : "My leave"} subtitle={decider ? "Approve leave, see who is away, and arrange cover for their classes." : "Apply for leave and see how many days you have left this year."} />
      {decider && done && <div className="mb-4"><Notice tone="green">{done === "approved" ? "Approved and the teacher has been told. Arrange cover for their classes under Substitutions." : "Rejected. The teacher has been told."}</Notice></div>}
      {decider && <Decide u={u} />}
      {u.role !== "management" && <Mine u={u} />}
      {u.role === "management" && <QuotaCard u={u} />}
    </>
  );
}

function LeaveList({ rows, who, actions }: { rows: Leave[]; who?: boolean; actions?: (l: Leave) => React.ReactNode }) {
  if (!rows.length) return <p className="text-sm text-slate-600">Nothing here.</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {rows.map((l) => (
        <li key={l.id} className="py-3">
          <div className="flex flex-wrap items-center gap-2">
            {who && <><b>{l.name}</b><span className="text-xs text-slate-500">{l.role === "hod" ? "HOD" : l.role === "principal" ? "Principal" : "Teacher"}{l.branch ? ` · ${l.branch}` : ""}</span></>}
            <span className="text-sm">{LEAVE_KINDS[l.kind]}</span>
            <span className="text-sm text-slate-600">{fmtDate(l.from_date)}{l.to_date !== l.from_date ? ` – ${fmtDate(l.to_date)}` : ""} · {l.days} day{l.days === 1 ? "" : "s"}</span>
            <Badge tone={STATUS[l.status as keyof typeof STATUS]}>{l.status}</Badge>
          </div>
          <div className="mt-0.5 text-sm text-slate-700">{l.reason}</div>
          {(l.decider || l.decision_note) && l.status !== "pending" && <div className="text-xs text-slate-500">{l.decider}{l.decision_note ? `: ${l.decision_note}` : ""}</div>}
          {actions?.(l)}
        </li>
      ))}
    </ul>
  );
}

async function Decide({ u }: { u: User }) {
  const today = todayIST();
  const data = await db(u, async (tx) => {
    const scope = "s.id <> $1 and s.role = any($2::text[]) and ($3::uuid is null or s.branch_id = $3)";
    const args = [u.id, deciderScope(u.role), u.role === "management" ? null : u.branchId];
    return {
      pending: await tx.q<Leave>(`${SELECT} where ${scope} and l.status = 'pending' order by l.from_date`, args),
      away: await tx.q<Leave>(`${SELECT} where ${scope} and l.status = 'approved' and l.from_date <= $4 and l.to_date >= $4 order by s.name`, [...args, today]),
      upcoming: await tx.q<Leave>(`${SELECT} where ${scope} and l.status = 'approved' and l.from_date > $4 order by l.from_date limit 20`, [...args, today]),
      recent: await tx.q<Leave>(`${SELECT} where ${scope} and l.status in ('approved','rejected') and l.decided_at > now() - interval '30 days' order by l.decided_at desc limit 20`, args),
      uncovered: (await tx.one<{ n: number }>(
        `select count(*)::int as n from staff_leave l join users s on s.id = l.staff_id
         join timetable_slots t on t.teacher_id = l.staff_id and t.day = extract(isodow from $4::date)::int
         where ${scope} and l.status = 'approved' and l.from_date <= $4 and l.to_date >= $4
           and not exists (select 1 from substitutions x where x.date = $4 and x.section_id = t.section_id and x.period = t.period)`, [...args, today]))!.n,
    };
  });
  return (
    <div className="mb-6 grid gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Waiting for you" value={data.pending.length} tone={data.pending.length ? "warn" : "default"} />
        <Stat label="On leave today" value={data.away.length} />
        <Stat label="Classes without cover today" value={data.uncovered} tone={data.uncovered ? "bad" : "good"} hint={<Link href="/app/substitutions" className="text-brand-700 hover:underline">Arrange cover →</Link>} />
        <Stat label="Approved, coming up" value={data.upcoming.length} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={`Waiting for a decision (${data.pending.length})`}>
          <LeaveList rows={data.pending} who actions={(l) => (
            <div className="mt-2 flex flex-wrap gap-2">
              <ActionForm action={decideStaffLeave.bind(null, l.id, true)} className="flex flex-wrap gap-2">
                <input name="note" className="input !py-1 text-sm" placeholder="Note (optional)" /><Submit className="btn-primary !py-1">Approve</Submit>
              </ActionForm>
              <ActionForm action={decideStaffLeave.bind(null, l.id, false)}><input type="hidden" name="note" value="" /><Submit className="btn-secondary !py-1">Reject</Submit></ActionForm>
            </div>
          )} />
        </Card>
        <div className="grid content-start gap-4">
          <Card title="Away today" actions={<Link href="/app/substitutions" className="btn-secondary !py-1 text-sm">Substitutions</Link>}><LeaveList rows={data.away} who /></Card>
          <Card title="Coming up"><LeaveList rows={data.upcoming} who /></Card>
        </div>
      </div>
      <Card title="Decided in the last 30 days"><LeaveList rows={data.recent} who /></Card>
    </div>
  );
}

async function Mine({ u }: { u: User }) {
  const today = todayIST();
  const year = academicYearStart(today);
  const data = await db(u, async (tx) => ({
    quota: await leaveQuota(tx),
    used: await leaveUsed(tx, u.id, year),
    rows: await tx.q<Leave>(`${SELECT} where l.staff_id = $1 order by l.from_date desc limit 50`, [u.id]),
    covers: await tx.q<{ date: string; period: number; section: string; subject: string | null; absent: string | null }>(
      `select to_char(x.date, 'YYYY-MM-DD') as date, x.period, s.grade || ' ' || s.name as section, sub.name as subject, a.name as absent
       from substitutions x join sections s on s.id = x.section_id left join subjects sub on sub.id = x.subject_id left join users a on a.id = x.absent_teacher_id
       where x.substitute_id = $1 and x.date >= $2 order by x.date, x.period limit 20`, [u.id, today]),
  }));
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-3 gap-3">
        {QUOTA_KINDS.map((k) => {
          const left = data.quota[k] - (data.used[k] ?? 0);
          return <Stat key={k} label={`${LEAVE_KINDS[k]} left`} value={Math.max(left, 0)} hint={`${data.used[k] ?? 0} of ${data.quota[k]} used`} tone={left <= 1 ? "warn" : "default"} />;
        })}
      </div>
      {data.covers.length > 0 && (
        <Card title="Cover classes assigned to you">
          <ul className="grid gap-1 text-sm">
            {data.covers.map((c, i) => <li key={i}><b>{c.date === today ? "Today" : fmtDate(c.date)}, period {c.period}</b> · {c.section}{c.subject ? ` · ${c.subject}` : ""}{c.absent ? <span className="text-slate-500"> (for {c.absent})</span> : null}</li>)}
          </ul>
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Apply for leave">
          <ActionForm action={applyStaffLeave} className="grid gap-2">
            <select name="kind" className="input">{Object.entries(LEAVE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <div className="grid grid-cols-2 gap-2">
              <div><label className="label">From</label><input type="date" name="from_date" defaultValue={today} required className="input" /></div>
              <div><label className="label">To</label><input type="date" name="to_date" className="input" /></div>
            </div>
            <textarea name="reason" rows={3} required className="input" placeholder="e.g. Fever / family function / board exam duty" />
            <p className="text-xs text-slate-500">Sundays are not counted. Sick leave can be applied up to 7 days after.</p>
            <Submit>Send for approval</Submit>
          </ActionForm>
        </Card>
        <Card title="My leave history" className="lg:col-span-2">
          <LeaveList rows={data.rows} actions={(l) => (l.status === "pending" || (l.status === "approved" && l.from_date > today)) ? (
            <div className="mt-1"><AdminButton action={cancelStaffLeave.bind(null, l.id)} confirm="Cancel this leave?">Cancel</AdminButton></div>
          ) : null} />
        </Card>
      </div>
    </div>
  );
}

async function QuotaCard({ u }: { u: User }) {
  const quota = await db(u, (tx) => leaveQuota(tx));
  return (
    <Card title="Yearly leave allowance (per staff member, April–March)">
      <ActionForm action={saveLeaveQuota} className="flex flex-wrap items-end gap-3">
        {QUOTA_KINDS.map((k) => (
          <div key={k}><label className="label">{LEAVE_KINDS[k]}</label><input type="number" name={k} min={0} max={365} defaultValue={quota[k]} className="input w-28" /></div>
        ))}
        <Submit className="btn-secondary">Save</Submit>
      </ActionForm>
    </Card>
  );
}
