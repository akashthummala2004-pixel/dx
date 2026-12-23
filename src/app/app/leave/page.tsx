import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { parentChildren, todayIST } from "@/lib/school";
import { Badge, Card, Empty, Notice, PageHeader, fmtDate } from "@/components/ui";
import { ActionForm, Submit } from "@/components/form-bits";
import { decideLeave, requestLeave } from "./actions";

type Leave = { id: string; name: string; section: string; from_date: string; to_date: string; days: number; reason: string; status: string; decision_note: string | null; decider: string | null; created_at: string };
const STATUS = { pending: "amber", approved: "green", rejected: "red" } as const;

export default async function LeavePage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const u = await requireUser("parent", "teacher", "principal", "management");
  const { done } = await searchParams;
  return u.role === "parent" ? <ParentLeave /> : <StaffLeave done={done} />;
}

const SELECT = `select l.id, u.name, s.grade || ' ' || s.name as section, l.from_date, l.to_date, (l.to_date - l.from_date + 1)::int as days, l.reason, l.status,
       l.decision_note, d.name as decider, l.created_at
  from leave_requests l join users u on u.id = l.student_id join student_profiles sp on sp.user_id = l.student_id
  join sections s on s.id = sp.section_id left join users d on d.id = l.decided_by`;

async function ParentLeave() {
  const u = await requireUser("parent");
  const data = await db(u, async (tx) => ({
    fam: await parentChildren(u, tx),
    rows: await tx.q<Leave>(`${SELECT} where sp.guardian_id = $1 order by l.created_at desc limit 50`, [u.id]),
  }));
  if (!data.fam.kids.length) return <Empty title="No student linked to your account yet." />;
  const today = todayIST();
  return (
    <>
      <PageHeader title="Leave" subtitle="Tell the school in advance; approved leave is not reported as an unexplained absence." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Apply for leave">
          <ActionForm action={requestLeave} className="grid gap-2">
            <select name="student_id" className="input">{data.fam.kids.map((k) => <option key={k.id} value={k.id}>{k.name} · {k.section}</option>)}</select>
            <div className="grid grid-cols-2 gap-2">
              <div><label className="label">From</label><input type="date" name="from_date" min={today} defaultValue={today} required className="input" /></div>
              <div><label className="label">To</label><input type="date" name="to_date" min={today} className="input" /></div>
            </div>
            <textarea name="reason" rows={3} required className="input" placeholder="e.g. Fever, family function in our village" />
            <Submit>Send request</Submit>
          </ActionForm>
        </Card>
        <Card title="History" className="lg:col-span-2"><List rows={data.rows} /></Card>
      </div>
    </>
  );
}

function List({ rows, actions }: { rows: Leave[]; actions?: (l: Leave) => React.ReactNode }) {
  if (!rows.length) return <p className="text-sm text-slate-600">Nothing here.</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {rows.map((l) => (
        <li key={l.id} className="py-3">
          <div className="flex flex-wrap items-center gap-2">
            <b>{l.name}</b><span className="text-sm text-slate-500">{l.section}</span>
            <span className="text-sm">{fmtDate(l.from_date)}{l.days > 1 ? ` – ${fmtDate(l.to_date)} (${l.days} days)` : ""}</span>
            <Badge tone={STATUS[l.status as keyof typeof STATUS]}>{l.status}</Badge>
          </div>
          <div className="mt-0.5 text-sm text-slate-700">{l.reason}</div>
          {l.status !== "pending" && <div className="text-xs text-slate-500">{l.decider ? `${l.decider}` : ""}{l.decision_note ? `: ${l.decision_note}` : ""}</div>}
          {actions?.(l)}
        </li>
      ))}
    </ul>
  );
}

async function StaffLeave({ done }: { done?: string }) {
  const u = await requireUser("teacher", "principal", "management");
  const data = await db(u, async (tx) => {
    const ids = await visibleSectionIds(u, tx);
    return {
      pending: await tx.q<Leave>(`${SELECT} where sp.section_id = any($1::uuid[]) and l.status = 'pending' order by l.from_date`, [ids]),
      recent: await tx.q<Leave>(`${SELECT} where sp.section_id = any($1::uuid[]) and l.status <> 'pending' order by l.decided_at desc limit 30`, [ids]),
    };
  });
  return (
    <>
      <PageHeader title="Leave requests" subtitle="From parents of students in your classes." />
      {done && <div className="mb-4"><Notice tone="green">{done === "approved" ? "Approved. The parent has been told, and absence alerts are skipped for those days." : "Rejected. The parent has been told."}</Notice></div>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={`Waiting for a decision (${data.pending.length})`}>
          <List rows={data.pending} actions={(l) => (
            <div className="mt-2 flex flex-wrap gap-2">
              <ActionForm action={decideLeave.bind(null, l.id, true)} className="flex gap-2">
                <input name="note" className="input !py-1 text-sm" placeholder="Note (optional)" /><Submit className="btn-primary !py-1">Approve</Submit>
              </ActionForm>
              <ActionForm action={decideLeave.bind(null, l.id, false)}><input type="hidden" name="note" value="" /><Submit className="btn-secondary !py-1">Reject</Submit></ActionForm>
            </div>
          )} />
        </Card>
        <Card title="Recently decided"><List rows={data.recent} /></Card>
      </div>
    </>
  );
}
