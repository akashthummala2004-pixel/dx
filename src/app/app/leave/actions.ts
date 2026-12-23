"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser, db, visibleSectionIds, audit } from "@/lib/auth";
import { queue, dispatch } from "@/lib/notify";

type State = { error?: string; message?: string } | null;

export async function requestLeave(_: State, f: FormData): Promise<State> {
  const u = await requireUser("parent");
  const studentId = String(f.get("student_id") ?? "");
  const from = String(f.get("from_date") ?? "");
  const to = String(f.get("to_date") ?? "") || from;
  const reason = String(f.get("reason") ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) return { error: "Choose valid dates." };
  if (reason.length < 3) return { error: "Give a short reason." };
  return db(u, async (tx) => {
    const kid = await tx.one<{ name: string; section_id: string }>("select u.name, sp.section_id from student_profiles sp join users u on u.id = sp.user_id where sp.user_id = $1 and sp.guardian_id = $2", [studentId, u.id]);
    if (!kid) return { error: "Choose your child." };
    await tx.q("insert into leave_requests (institution_id, student_id, from_date, to_date, reason, requested_by) values ($1,$2,$3,$4,$5,$6)", [u.institutionId, studentId, from, to, reason, u.id]);
    const teachers = await tx.q<{ id: string }>("select distinct teacher_id as id from teacher_assignments where section_id = $1", [kid.section_id]);
    for (const t of teachers) await queue(tx, { institutionId: u.institutionId, recipientId: t.id, channel: "app", subject: "Leave request", body: `${kid.name}: ${from}${to !== from ? ` to ${to}` : ""} · ${reason.slice(0, 120)}` });
    await audit(u, tx, "leave.request", { studentId, from, to });
    revalidatePath("/app/leave");
    return { message: "Sent to the class teachers. You'll be notified when it is approved." };
  });
}

export async function decideLeave(id: string, approve: boolean, _: State, f: FormData): Promise<State> {
  const u = await requireUser("teacher", "principal", "management");
  const note = String(f.get("note") ?? "").trim() || null;
  const r = await db(u, async (tx) => {
    const l = await tx.one<{ student_id: string; section_id: string; requested_by: string | null; name: string; from_date: string; to_date: string; status: string }>(
      `select l.student_id, sp.section_id, l.requested_by, u.name, to_char(l.from_date, 'DD Mon') as from_date, to_char(l.to_date, 'DD Mon') as to_date, l.status
       from leave_requests l join student_profiles sp on sp.user_id = l.student_id join users u on u.id = l.student_id where l.id = $1`, [id]);
    if (!l || !(await visibleSectionIds(u, tx)).includes(l.section_id)) return { error: "Not found." };
    if (l.status !== "pending") return { error: "Already decided." };
    await tx.q("update leave_requests set status = $2, decided_by = $3, decided_at = now(), decision_note = $4 where id = $1", [id, approve ? "approved" : "rejected", u.id, note]);
    if (l.requested_by)
      await queue(tx, { institutionId: u.institutionId, recipientId: l.requested_by, channel: "app", subject: `Leave ${approve ? "approved" : "not approved"}`,
        body: `${l.name.split(" ")[0]}, ${l.from_date}${l.to_date !== l.from_date ? ` – ${l.to_date}` : ""}${note ? `: ${note}` : ""}` });
    await audit(u, tx, approve ? "leave.approve" : "leave.reject", { id });
    return { message: approve ? "Approved. Absence alerts are skipped for these days." : "Rejected. The parent has been told." };
  });
  await dispatch(u.institutionId);
  if (r.error) return r;
  // the request leaves the pending list, so confirm on the page itself
  redirect(`/app/leave?done=${approve ? "approved" : "rejected"}`);
}
