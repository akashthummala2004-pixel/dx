"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser, db, audit } from "@/lib/auth";
import { queue, dispatch } from "@/lib/notify";
import { todayIST } from "@/lib/school";
import { academicYearStart } from "@/lib/admissions";
import { DEFAULT_QUOTA, LEAVE_KINDS, QUOTA_KINDS, WORKDAYS_SQL, deciderScope, isLeaveKind, leaveQuota, leaveUsed } from "@/lib/staff-leave";

type State = { error?: string; message?: string } | null;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

export async function applyStaffLeave(_: State, f: FormData): Promise<State> {
  const u = await requireUser("teacher", "hod", "principal");
  const kind = str(f, "kind");
  const from = str(f, "from_date");
  const to = str(f, "to_date") || from;
  const reason = str(f, "reason");
  if (!isLeaveKind(kind)) return { error: "Choose the type of leave." };
  if (!isDate(from) || !isDate(to) || to < from) return { error: "Choose valid dates." };
  if (reason.length < 3) return { error: "Give a short reason." };
  // sick leave may be applied for after the fact (up to a week); other leave in advance or for today
  const earliest = new Date(Date.parse(todayIST()) - (kind === "sick" ? 7 : 0) * 864e5).toISOString().slice(0, 10);
  if (from < earliest) return { error: kind === "sick" ? "Sick leave can be applied up to 7 days after." : "Leave can't start in the past." };
  const r = await db(u, async (tx) => {
    if (await tx.one("select 1 from staff_leave where staff_id = $1 and status in ('pending','approved') and from_date <= $3 and to_date >= $2", [u.id, from, to]))
      return { error: "You already have leave on some of these days." };
    const days = (await tx.one<{ n: number }>("select count(*)::int as n from generate_series($1::date, $2::date, interval '1 day') d where extract(isodow from d) < 7", [from, to]))!.n;
    if (!days) return { error: "Those days are all Sundays." };
    if ((QUOTA_KINDS as readonly string[]).includes(kind)) {
      const quota = await leaveQuota(tx);
      const used = await leaveUsed(tx, u.id, academicYearStart(from));
      const left = quota[kind as keyof typeof quota] - (used[kind] ?? 0);
      if (days > left) return { error: `Only ${Math.max(left, 0)} day(s) of ${LEAVE_KINDS[kind].toLowerCase()} left this year. Choose “Leave without pay” for the rest.` };
    }
    await tx.q("insert into staff_leave (institution_id, staff_id, kind, from_date, to_date, reason) values ($1,$2,$3,$4,$5,$6)", [u.institutionId, u.id, kind, from, to, reason]);
    // tell whoever decides: the branch principal (or management for a principal's own leave)
    const deciders = await tx.q<{ id: string }>(
      u.role === "principal" ? "select id from users where role = 'management' and active"
        : "select id from users where active and ((role = 'principal' and branch_id = $1) or (role = 'management' and not exists (select 1 from users p where p.role = 'principal' and p.branch_id = $1 and p.active)))",
      u.role === "principal" ? [] : [u.branchId]);
    for (const d of deciders)
      await queue(tx, { institutionId: u.institutionId, recipientId: d.id, channel: "app", subject: "Staff leave request", body: `${u.name}: ${LEAVE_KINDS[kind]}, ${from}${to !== from ? ` to ${to}` : ""} (${days} day${days > 1 ? "s" : ""}) · ${reason.slice(0, 120)}` });
    await audit(u, tx, "staff_leave.apply", { kind, from, to });
    return { message: `Sent for approval (${days} working day${days > 1 ? "s" : ""}). You'll be notified of the decision.` };
  });
  await dispatch(u.institutionId);
  revalidatePath("/app/staff-leave");
  return r;
}

export async function decideStaffLeave(id: string, approve: boolean, _: State, f: FormData): Promise<State> {
  const u = await requireUser("principal", "management");
  const note = str(f, "note") || null;
  const r = await db(u, async (tx) => {
    const l = await tx.one<{ staff_id: string; role: string; branch_id: string | null; status: string; kind: string; from_date: string; to_date: string; days: number }>(
      `select l.staff_id, s.role, s.branch_id, l.status, l.kind, to_char(l.from_date, 'YYYY-MM-DD') as from_date, to_char(l.to_date, 'YYYY-MM-DD') as to_date, ${WORKDAYS_SQL} as days
       from staff_leave l join users s on s.id = l.staff_id where l.id = $1`, [id]);
    if (!l || l.staff_id === u.id || !deciderScope(u.role).includes(l.role) || (u.role === "principal" && l.branch_id !== u.branchId)) return { error: "Not found." };
    if (l.status !== "pending") return { error: "Already decided." };
    await tx.q("update staff_leave set status = $2, decided_by = $3, decided_at = now(), decision_note = $4 where id = $1", [id, approve ? "approved" : "rejected", u.id, note]);
    await queue(tx, { institutionId: u.institutionId, recipientId: l.staff_id, channel: "app", subject: `Leave ${approve ? "approved" : "not approved"}`,
      body: `${LEAVE_KINDS[l.kind as keyof typeof LEAVE_KINDS]}, ${l.from_date}${l.to_date !== l.from_date ? ` to ${l.to_date}` : ""}${note ? `: ${note}` : ""}` });
    await audit(u, tx, approve ? "staff_leave.approve" : "staff_leave.reject", { id });
    return null;
  });
  await dispatch(u.institutionId);
  if (r) return r;
  revalidatePath("/app/substitutions");
  // the request leaves the pending list, so confirm on the page itself
  redirect(`/app/staff-leave?done=${approve ? "approved" : "rejected"}`);
}

export async function cancelStaffLeave(id: string): Promise<State> {
  const u = await requireUser("teacher", "hod", "principal");
  const r = await db(u, async (tx) => {
    const l = await tx.one<{ status: string; from_date: string }>("select status, to_char(from_date, 'YYYY-MM-DD') as from_date from staff_leave where id = $1 and staff_id = $2", [id, u.id]);
    if (!l) return { error: "Not found." };
    if (l.status === "rejected" || l.status === "cancelled") return { error: "Nothing to cancel." };
    if (l.status === "approved" && l.from_date <= todayIST()) return { error: "Leave that has already started can't be cancelled here; ask the principal." };
    await tx.q("update staff_leave set status = 'cancelled' where id = $1", [id]);
    // free the cover teachers who were booked for this leave
    const subs = await tx.q<{ substitute_id: string; date: string; period: number }>("delete from substitutions where leave_id = $1 returning substitute_id, to_char(date, 'DD Mon') as date, period", [id]);
    for (const s of subs)
      await queue(tx, { institutionId: u.institutionId, recipientId: s.substitute_id, channel: "app", subject: "Cover class cancelled", body: `${s.date}, period ${s.period}: ${u.name} is back, so you are not needed for this class.` });
    await audit(u, tx, "staff_leave.cancel", { id });
    return { message: "Leave cancelled." };
  });
  await dispatch(u.institutionId);
  revalidatePath("/app/staff-leave");
  return r;
}

export async function saveLeaveQuota(_: State, f: FormData): Promise<State> {
  const u = await requireUser("management");
  const q: Record<string, number> = {};
  for (const k of QUOTA_KINDS) {
    const n = Number(str(f, k) || DEFAULT_QUOTA[k]);
    if (!Number.isInteger(n) || n < 0 || n > 365) return { error: `${LEAVE_KINDS[k]}: enter whole days between 0 and 365.` };
    q[k] = n;
  }
  await db(u, async (tx) => {
    await tx.q("update institutions set staff_leave_quota = $1 where id = $2", [JSON.stringify(q), u.institutionId]);
    await audit(u, tx, "staff_leave.quota", q);
  });
  revalidatePath("/app/staff-leave");
  return { message: "Leave allowance saved." };
}
