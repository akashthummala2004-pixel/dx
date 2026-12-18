"use server";

import { revalidatePath } from "next/cache";
import { requireUser, db } from "@/lib/auth";
import { LANGUAGES } from "@/lib/ai";

export async function saveLanguage(form: FormData) {
  const u = await requireUser();
  const lang = String(form.get("lang"));
  if (!LANGUAGES[lang]) return;
  await db(u, (tx) => tx.q("update users set preferred_language = $2 where id = $1", [u.id, lang]));
  revalidatePath("/app", "layout");
}
