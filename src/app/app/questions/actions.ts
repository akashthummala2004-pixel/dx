"use server";

import { revalidatePath } from "next/cache";
import { requireUser, db, audit } from "@/lib/auth";
import { chatJson, LANGUAGES } from "@/lib/ai";

const staff = () => requireUser("teacher", "hod", "principal");

export async function approveQuestion(id: string) {
  const u = await staff();
  await db(u, (tx) => tx.q("update questions set status = 'approved' where id = $1", [id]));
  revalidatePath("/app/questions");
}

export async function approveAll(ids: string[]) {
  const u = await staff();
  await db(u, async (tx) => {
    await tx.q("update questions set status = 'approved' where id = any($1::uuid[])", [ids]);
    await audit(u, tx, "questions.approve_bulk", { count: ids.length });
  });
  revalidatePath("/app/questions");
  return { message: `${ids.length} questions approved` };
}

export async function deleteQuestion(id: string) {
  const u = await staff();
  await db(u, (tx) => tx.q("delete from questions where id = $1", [id]));
  revalidatePath("/app/questions");
}

function parseOptions(raw: FormDataEntryValue | null) {
  const opts = String(raw ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
  return opts.length >= 2 ? opts : null;
}

export async function updateQuestion(id: string, form: FormData) {
  const u = await staff();
  const options = parseOptions(form.get("options"));
  let answer = String(form.get("answer") ?? "").trim();
  if (options && !options.includes(answer)) answer = options.find((o) => o.toLowerCase() === answer.toLowerCase()) ?? options[0];
  await db(u, (tx) =>
    tx.q(
      `update questions set stem = $2, options = $3, answer = $4, bloom = $5, difficulty = $6, topic_id = $7, explanation = $8 where id = $1`,
      [id, String(form.get("stem")), options ? JSON.stringify(options) : null, answer, String(form.get("bloom")), Number(form.get("difficulty") ?? 2), String(form.get("topic_id") || "") || null, String(form.get("explanation") || "") || null],
    ),
  );
  revalidatePath("/app/questions");
}

export async function createQuestion(form: FormData) {
  const u = await staff();
  const options = parseOptions(form.get("options"));
  const answer = String(form.get("answer") ?? "").trim();
  await db(u, (tx) =>
    tx.q(
      `insert into questions (institution_id, subject_id, topic_id, type, stem, options, answer, bloom, status, source, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,'approved','manual',$9)`,
      [u.institutionId, String(form.get("subject_id")), String(form.get("topic_id") || "") || null, options ? "mcq" : "short", String(form.get("stem")), options ? JSON.stringify(options) : null, options && !options.includes(answer) ? options[0] : answer, String(form.get("bloom") ?? "understand"), u.id],
    ),
  );
  revalidatePath("/app/questions");
}

/** Creates a translated copy (draft) of a question, for bilingual papers. */
export async function translateQuestion(id: string, lang: string) {
  const u = await staff();
  const q = await db(u, (tx) => tx.one<{ stem: string; options: string[] | null; answer: string; explanation: string | null; type: string }>("select stem, options, answer, explanation, type from questions where id = $1", [id]));
  if (!q) return { error: "Not found" };
  const out = await chatJson<{ stem: string; options: string[] | null; answer: string; explanation: string }>([
    { role: "system", content: `Translate this exam question into ${LANGUAGES[lang]} for Indian students. Keep numbers, symbols and formulae unchanged; add the English term in brackets for technical words. The translated "answer" must be exactly one of the translated "options" (same position). Return JSON {"stem","options","answer","explanation"}.` },
    { role: "user", content: JSON.stringify(q) },
  ]);
  if (!out) return { error: "Translation needs an AI provider (set GEMINI_API_KEY)." };
  const idx = q.options?.indexOf(q.answer) ?? -1;
  const answer = out.options && idx >= 0 ? out.options[idx] ?? out.answer : out.answer;
  await db(u, (tx) =>
    tx.q(
      `insert into questions (institution_id, subject_id, topic_id, material_id, co_id, type, stem, options, answer, explanation, bloom, difficulty, language, status, source, created_by)
       select institution_id, subject_id, topic_id, material_id, co_id, type, $2, $3, $4, $5, bloom, difficulty, $6, 'draft', 'ai', $7 from questions where id = $1`,
      [id, out.stem, out.options ? JSON.stringify(out.options) : null, answer, out.explanation ?? null, lang, u.id],
    ),
  );
  revalidatePath("/app/questions");
  return { message: `${LANGUAGES[lang]} copy added as a draft` };
}
