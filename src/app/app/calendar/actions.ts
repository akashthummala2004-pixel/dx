"use server";

import { revalidatePath } from "next/cache";
import { requireUser, db, audit } from "@/lib/auth";
import { queue, dispatch } from "@/lib/notify";

type State = { error?: string; message?: string } | null;
const KINDS = ["holiday", "exam", "event", "ptm", "sports", "other"];

export async function addEvent(_: State, f: FormData): Promise<State> {
  const u = await requireUser("management", "principal");
  const kind = String(f.get("kind") ?? "event");
  const title = String(f.get("title") ?? "").trim();
  const start = String(f.get("start_date") ?? "");
  const end = String(f.get("end_date") ?? "") || start;
  const audience = String(f.get("audience") ?? "all");
  const description = String(f.get("description") ?? "").trim() || null;
  if (!KINDS.includes(kind) || !["all", "staff", "parents"].includes(audience)) return { error: "Choose a type and audience." };
  if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start) return { error: "Give a title and valid dates." };
  const branch = u.role === "principal" ? u.branchId : String(f.get("branch_id") ?? "") || null;
  const notify = f.get("notify") === "on" && audience !== "staff";
  const n = await db(u, async (tx) => {
    await tx.q("insert into school_events (institution_id, branch_id, kind, title, description, start_date, end_date, audience, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [u.institutionId, branch, kind, title, description, start, end, audience, u.id]);
    let sent = 0;
    if (notify) {
      const parents = await tx.q<{ id: string }>(
        `select distinct sp.guardian_id as id from student_profiles sp join sections s on s.id = sp.section_id
         where sp.guardian_id is not null and ($1::uuid is null or s.branch_id = $1)`, [branch]);
      const when = start === end ? new Date(start).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : `${new Date(start).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} – ${new Date(end).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`;
      for (const p of parents) await queue(tx, { institutionId: u.institutionId, recipientId: p.id, channel: "app", subject: title, body: `${when}${description ? `: ${description}` : ""}` });
      sent = parents.length;
    }
    await audit(u, tx, "calendar.add", { kind, title, start, end, notified: sent });
    return sent;
  });
  if (n) await dispatch(u.institutionId);
  revalidatePath("/app/calendar");
  return { message: `Added to the calendar${n ? ` and ${n} parents notified` : ""}.` };
}

export async function deleteEvent(id: string) {
  const u = await requireUser("management", "principal");
  await db(u, async (tx) => {
    const e = await tx.one<{ branch_id: string | null; title: string }>("select branch_id, title from school_events where id = $1", [id]);
    if (!e || (u.role === "principal" && e.branch_id !== u.branchId)) throw new Error("You can only remove your branch's events.");
    await tx.q("delete from school_events where id = $1", [id]);
    await audit(u, tx, "calendar.delete", { id, title: e.title });
  });
  revalidatePath("/app/calendar");
  return { message: "Removed." };
}
