"use server";

import { revalidatePath } from "next/cache";
import { requireUser, db, audit, visibleSectionIds } from "@/lib/auth";
import { dispatch, localize, queue } from "@/lib/notify";

type State = { error?: string; message?: string } | null;

export async function postNotice(_: State, f: FormData): Promise<State> {
  const u = await requireUser("management", "principal", "hod", "teacher");
  const title = String(f.get("title") ?? "").trim(), body = String(f.get("body") ?? "").trim();
  const audience = String(f.get("audience") ?? "all");
  const target = String(f.get("target") ?? ""); // "" | "branch:<id>" | "section:<id>"
  if (!title || !body) return { error: "Title and message are required." };
  if (!["all", "staff", "students", "parents"].includes(audience)) return { error: "Choose an audience." };
  const [kind, id] = target.split(":");
  const whatsapp = f.get("whatsapp") === "on" && audience !== "staff" && audience !== "students";

  const recipients = await db(u, async (tx) => {
    const visible = await visibleSectionIds(u, tx);
    let branchId: string | null = null, sectionId: string | null = null;
    if (kind === "section") {
      if (!visible.includes(id)) throw new Error("Not your section");
      sectionId = id;
    } else if (kind === "branch") {
      if (u.role !== "management" && id !== u.branchId) throw new Error("Not your branch");
      branchId = id;
    } else if (u.role !== "management") {
      if (u.role === "teacher") return { error: "Teachers post notices to one of their sections." } as const;
      branchId = u.branchId;
    }
    await tx.q("insert into notices (institution_id, branch_id, section_id, audience, title, body, created_by) values ($1,$2,$3,$4,$5,$6,$7)",
      [u.institutionId, branchId, sectionId, audience, title, body, u.id]);
    await audit(u, tx, "notice.post", { title, audience, branchId, sectionId });
    if (!whatsapp) return [];
    return tx.q<{ id: string; lang: string }>(
      `select distinct g.id, g.preferred_language as lang from student_profiles sp join sections s on s.id = sp.section_id join users g on g.id = sp.guardian_id
       join users st on st.id = sp.user_id
       where g.active and st.active and sp.section_id = any($1::uuid[]) and ($2::uuid is null or s.branch_id = $2) and ($3::uuid is null or s.id = $3)`,
      [visible, branchId, sectionId]);
  }).catch((e: Error) => ({ error: e.message }) as const);
  if ("error" in recipients) return { error: recipients.error };

  if (recipients.length) {
    const byLang = new Map<string, string>();
    for (const lang of new Set(recipients.map((r) => r.lang))) byLang.set(lang, await localize(`${title}\n\n${body}`, lang));
    await db(u, async (tx) => {
      for (const r of recipients) await queue(tx, { institutionId: u.institutionId, recipientId: r.id, channel: "whatsapp", language: r.lang, subject: title, body: byLang.get(r.lang)! });
    });
    await dispatch(u.institutionId);
  }
  revalidatePath("/app/notices");
  return { message: `Notice posted${recipients.length ? ` and sent to ${recipients.length} parents on WhatsApp` : ""}.` };
}

export async function deleteNotice(id: string) {
  const u = await requireUser("management", "principal", "hod", "teacher");
  await db(u, (tx) => tx.q("delete from notices where id = $1 and (created_by = $2 or $3)", [id, u.id, u.role === "management"]));
  revalidatePath("/app/notices");
}
