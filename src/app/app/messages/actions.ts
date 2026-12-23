"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser, db, visibleSectionIds, audit, type User } from "@/lib/auth";
import type { Tx } from "@/lib/db";
import { queue, dispatch } from "@/lib/notify";
import { contactsFor } from "@/lib/school";

type State = { error?: string; message?: string } | null;
const STAFF = ["teacher", "principal", "management", "hod"] as const;

async function post(u: User, tx: Tx, threadId: string, body: string) {
  const t = await tx.one<{ parent_id: string; staff_id: string; student_id: string; subject: string }>("select parent_id, staff_id, student_id, subject from message_threads where id = $1", [threadId]);
  if (!t || (t.parent_id !== u.id && t.staff_id !== u.id)) return null;
  const fromParent = t.parent_id === u.id;
  await tx.q("insert into messages (institution_id, thread_id, student_id, sender_id, body) values ($1,$2,$3,$4,$5)", [u.institutionId, threadId, t.student_id, u.id, body]);
  await tx.q(`update message_threads set last_at = now(), ${fromParent ? "staff_unread = staff_unread + 1" : "parent_unread = parent_unread + 1"} where id = $1`, [threadId]);
  await queue(tx, { institutionId: u.institutionId, recipientId: fromParent ? t.staff_id : t.parent_id, channel: "app", subject: `Message from ${u.name.split(" (")[0]}`, body: `${t.subject}: ${body.slice(0, 140)}` });
  return t;
}

export async function startThread(_: State, f: FormData): Promise<State> {
  const u = await requireUser("parent", ...STAFF);
  const studentId = String(f.get("student_id") ?? "");
  const subject = String(f.get("subject") ?? "").trim();
  const body = String(f.get("body") ?? "").trim();
  if (!subject || body.length < 2) return { error: "Write a subject and a message." };
  const id = await db(u, async (tx) => {
    let parentId: string, staffId: string;
    if (u.role === "parent") {
      const kid = await tx.one("select 1 from student_profiles where user_id = $1 and guardian_id = $2", [studentId, u.id]);
      staffId = String(f.get("staff_id") ?? "");
      if (!kid || !(await contactsFor(tx, studentId)).some((c) => c.id === staffId)) return null;
      parentId = u.id;
    } else {
      const s = await tx.one<{ section_id: string; guardian_id: string | null }>("select section_id, guardian_id from student_profiles where user_id = $1", [studentId]);
      if (!s?.guardian_id || !(await visibleSectionIds(u, tx)).includes(s.section_id)) return null;
      parentId = s.guardian_id; staffId = u.id;
    }
    const t = (await tx.one<{ id: string }>("insert into message_threads (institution_id, student_id, parent_id, staff_id, subject) values ($1,$2,$3,$4,$5) returning id",
      [u.institutionId, studentId, parentId, staffId, subject]))!;
    await post(u, tx, t.id, body);
    await audit(u, tx, "message.start", { threadId: t.id, studentId });
    return t.id;
  });
  if (!id) return { error: u.role === "parent" ? "Choose your child and one of their teachers." : "That student has no linked parent, or isn't in your classes." };
  await dispatch(u.institutionId);
  redirect(`/app/messages/${id}`);
}

export async function reply(threadId: string, _: State, f: FormData): Promise<State> {
  const u = await requireUser("parent", ...STAFF);
  const body = String(f.get("body") ?? "").trim();
  if (!body) return { error: "Write a message." };
  const ok = await db(u, (tx) => post(u, tx, threadId, body));
  if (!ok) return { error: "Conversation not found." };
  await dispatch(u.institutionId);
  revalidatePath(`/app/messages/${threadId}`);
  return { message: "Sent." };
}
