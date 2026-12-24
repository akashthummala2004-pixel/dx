import type { Tx } from "./db";

export const LEAVE_KINDS = {
  casual: "Casual leave",
  sick: "Sick leave",
  earned: "Earned leave",
  duty: "On duty (exam, training)",
  unpaid: "Leave without pay",
} as const;
export type LeaveKind = keyof typeof LEAVE_KINDS;
export const isLeaveKind = (k: string): k is LeaveKind => k in LEAVE_KINDS;

/** Kinds that come out of a yearly allowance. */
export const QUOTA_KINDS = ["casual", "sick", "earned"] as const;
export type Quota = Record<(typeof QUOTA_KINDS)[number], number>;
export const DEFAULT_QUOTA: Quota = { casual: 12, sick: 10, earned: 15 };

export async function leaveQuota(tx: Tx): Promise<Quota> {
  const r = await tx.one<{ q: Partial<Quota> | null }>("select staff_leave_quota as q from institutions limit 1");
  return { ...DEFAULT_QUOTA, ...(r?.q ?? {}) };
}

/** Working days (Mon–Sat) in an inclusive date range, as SQL usable in selects over staff_leave. */
export const WORKDAYS_SQL = "(select count(*)::int from generate_series(l.from_date, l.to_date, interval '1 day') d where extract(isodow from d) < 7)";

/** Days used per kind this academic year (approved only). */
export async function leaveUsed(tx: Tx, staffId: string, yearStart: string) {
  const rows = await tx.q<{ kind: LeaveKind; days: number }>(
    `select l.kind, sum(${WORKDAYS_SQL})::int as days from staff_leave l
     where l.staff_id = $1 and l.status = 'approved' and l.from_date >= $2::date group by l.kind`, [staffId, yearStart]);
  return Object.fromEntries(rows.map((r) => [r.kind, r.days])) as Partial<Record<LeaveKind, number>>;
}

/** Staff whose leave this user decides: principals their branch's teachers & HODs; management everyone else. */
export function deciderScope(role: string) {
  return role === "management" ? ["teacher", "hod", "principal"] : ["teacher", "hod"];
}
