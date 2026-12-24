"use server";

import { revalidatePath } from "next/cache";
import { requireUser, db, audit, type User } from "@/lib/auth";
import type { Tx } from "@/lib/db";
import { queue, dispatch } from "@/lib/notify";
import { schoolPeriods, todayIST } from "@/lib/school";

type State = { error?: string; message?: string } | null;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const leaders = () => requireUser("principal", "management");

async function sectionInScope(u: User, tx: Tx, sectionId: string) {
  return tx.one<{ branch_id: string; label: string }>(
    "select branch_id, grade || ' ' || name as label from sections where id = $1 and ($2::uuid is null or branch_id = $2)", [sectionId, u.role === "management" ? null : u.branchId]);
}

/** Book a cover teacher for one class period, after checking they are really free. */
export async function assignSubstitute(_: State, f: FormData): Promise<State> {
  const u = await leaders();
  const date = str(f, "date"), sectionId = str(f, "section_id"), subId = str(f, "substitute_id");
  const period = Number(str(f, "period"));
  if (!isDate(date) || !Number.isInteger(period) || !subId) return { error: "Choose a teacher." };
  if (date < todayIST()) return { error: "That day has passed." };
  const r = await db(u, async (tx) => {
    const sec = await sectionInScope(u, tx, sectionId);
    if (!sec) return { error: "Not found." };
    const slot = await tx.one<{ subject_id: string | null; teacher_id: string | null; subject: string | null; teacher: string | null }>(
      `select t.subject_id, t.teacher_id, sub.name as subject, tu.name as teacher from timetable_slots t left join subjects sub on sub.id = t.subject_id left join users tu on tu.id = t.teacher_id
       where t.section_id = $1 and t.period = $2 and t.day = extract(isodow from $3::date)::int`, [sectionId, period, date]);
    if (!slot) return { error: "There is no class in that period." };
    const sub = await tx.one<{ name: string }>("select name from users where id = $1 and active and role in ('teacher','hod') and ($2::uuid is null or branch_id = $2)", [subId, sec.branch_id]);
    if (!sub) return { error: "Choose a teacher from this branch." };
    const busy = await tx.one<{ why: string }>(
      `select 'teaching ' || s.grade || ' ' || s.name as why from timetable_slots t join sections s on s.id = t.section_id
         where t.teacher_id = $1 and t.period = $2 and t.day = extract(isodow from $3::date)::int
         and not exists (select 1 from staff_leave l where l.staff_id = $1 and l.status = 'approved' and $3::date between l.from_date and l.to_date)
       union all select 'already covering ' || s.grade || ' ' || s.name from substitutions x join sections s on s.id = x.section_id
         where x.substitute_id = $1 and x.date = $3::date and x.period = $2 and x.section_id <> $4
       union all select 'on leave' from staff_leave l where l.staff_id = $1 and l.status = 'approved' and $3::date between l.from_date and l.to_date
       limit 1`, [subId, period, date, sectionId]);
    if (busy) return { error: `${sub.name} is ${busy.why} then.` };
    const leave = slot.teacher_id ? await tx.one<{ id: string }>("select id from staff_leave where staff_id = $1 and status = 'approved' and $2::date between from_date and to_date limit 1", [slot.teacher_id, date]) : null;
    const prev = await tx.one<{ substitute_id: string }>("select substitute_id from substitutions where date = $1 and section_id = $2 and period = $3", [date, sectionId, period]);
    await tx.q(
      `insert into substitutions (institution_id, date, section_id, period, subject_id, absent_teacher_id, substitute_id, leave_id, note, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       on conflict (date, section_id, period) do update set substitute_id = excluded.substitute_id, note = excluded.note, created_by = excluded.created_by, created_at = now()`,
      [u.institutionId, date, sectionId, period, slot.subject_id, slot.teacher_id, subId, leave?.id ?? null, str(f, "note") || null, u.id]);
    const periods = await schoolPeriods(tx);
    const p = periods[period - 1];
    const when = `${date === todayIST() ? "Today" : date}, period ${p?.label ?? period}${p ? ` (${p.start}–${p.end})` : ""}`;
    await queue(tx, { institutionId: u.institutionId, recipientId: subId, channel: "app", subject: "Cover class",
      body: `${when}: please take ${sec.label}${slot.subject ? ` · ${slot.subject}` : ""}${slot.teacher ? ` for ${slot.teacher}` : ""}.${str(f, "note") ? ` Note: ${str(f, "note")}` : ""}` });
    if (prev && prev.substitute_id !== subId)
      await queue(tx, { institutionId: u.institutionId, recipientId: prev.substitute_id, channel: "app", subject: "Cover class changed", body: `${when}: ${sec.label} has been given to another teacher. You are free.` });
    await audit(u, tx, "substitution.assign", { date, sectionId, period, subId });
    return { message: `${sub.name} will take ${sec.label}, period ${period}. They have been notified.` };
  });
  await dispatch(u.institutionId);
  revalidatePath("/app/substitutions");
  return r;
}

export async function removeSubstitute(id: string): Promise<State> {
  const u = await leaders();
  const r = await db(u, async (tx) => {
    const x = await tx.one<{ substitute_id: string; section_id: string; period: number; date: string }>(
      "select substitute_id, section_id, period, to_char(date, 'YYYY-MM-DD') as date from substitutions where id = $1", [id]);
    if (!x || !(await sectionInScope(u, tx, x.section_id))) return { error: "Not found." };
    await tx.q("delete from substitutions where id = $1", [id]);
    await queue(tx, { institutionId: u.institutionId, recipientId: x.substitute_id, channel: "app", subject: "Cover class cancelled", body: `${x.date}, period ${x.period}: you are no longer needed for this cover class.` });
    await audit(u, tx, "substitution.remove", { id });
    return { message: "Removed." };
  });
  await dispatch(u.institutionId);
  revalidatePath("/app/substitutions");
  return r;
}

/** A teacher is absent without having applied (fell ill this morning): record approved leave for the day. */
export async function recordAbsence(_: State, f: FormData): Promise<State> {
  const u = await leaders();
  const date = str(f, "date"), staffId = str(f, "staff_id");
  const reason = str(f, "reason") || "Absent (recorded by office)";
  if (!isDate(date) || !staffId) return { error: "Choose the teacher." };
  const r = await db(u, async (tx) => {
    const s = await tx.one<{ name: string }>("select name from users where id = $1 and role in ('teacher','hod') and active and ($2::uuid is null or branch_id = $2)", [staffId, u.role === "management" ? null : u.branchId]);
    if (!s) return { error: "Not found." };
    if (await tx.one("select 1 from staff_leave where staff_id = $1 and status in ('pending','approved') and $2::date between from_date and to_date", [staffId, date]))
      return { error: `${s.name} already has leave on that day. Approve it under Staff leave if it is pending.` };
    await tx.q(`insert into staff_leave (institution_id, staff_id, kind, from_date, to_date, reason, status, decided_by, decided_at)
                values ($1,$2,'casual',$3,$3,$4,'approved',$5,now())`, [u.institutionId, staffId, date, reason, u.id]);
    await audit(u, tx, "staff_leave.record", { staffId, date });
    return { message: `${s.name} marked absent. Their classes are listed below for cover.` };
  });
  revalidatePath("/app/substitutions");
  revalidatePath("/app/staff-leave");
  return r;
}
