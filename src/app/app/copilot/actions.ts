"use server";

import { redirect } from "next/navigation";
import { requireUser, db, audit } from "@/lib/auth";
import { COPILOT_KINDS, runCopilot, type CopilotKind } from "@/lib/copilot";
import { LANGUAGES, translate } from "@/lib/ai";

export async function runCopilotAction(_: unknown, form: FormData) {
  const u = await requireUser("teacher", "hod", "principal");
  const kind = String(form.get("kind")) as CopilotKind;
  if (!(kind in COPILOT_KINDS)) return { error: "Pick what to create." };
  const topic = String(form.get("topic") ?? "").trim();
  if (!topic) return { error: "Enter a topic." };
  const language = String(form.get("language") ?? "en");
  const subject = await db(u, (tx) =>
    tx.one<{ id: string; name: string; grade: string; board: string | null }>(
      "select s.id, s.name, s.grade, i.board from subjects s join institutions i on i.id = s.institution_id where s.id = $1", [String(form.get("subject_id"))]),
  );
  if (!subject) return { error: "Unknown subject." };
  const input = {
    kind, topic, subject: subject.name, grade: subject.grade, board: subject.board ?? "CBSE",
    duration: String(form.get("duration") ?? ""), notes: String(form.get("notes") ?? ""), institutionKind: u.institutionKind,
  };
  let content: string;
  try {
    content = (await runCopilot(input)).content;
    if (language !== "en") content = await translate(content, language);
  } catch (e) {
    return { error: (e as Error).message };
  }
  const id = await db(u, async (tx) => {
    const r = await tx.one<{ id: string }>(
      "insert into copilot_docs (institution_id, author_id, kind, title, input, content, language) values ($1,$2,$3,$4,$5,$6,$7) returning id",
      [u.institutionId, u.id, kind, `${COPILOT_KINDS[kind].label}: ${topic}`, JSON.stringify({ ...input, subject_id: subject.id }), content, language],
    );
    await audit(u, tx, "copilot.generate", { kind, topic });
    return r!.id;
  });
  redirect(`/app/copilot/${id}`);
}

export async function translateDoc(id: string, lang: string) {
  const u = await requireUser("teacher", "hod", "principal");
  const doc = await db(u, (tx) => tx.one<{ kind: string; title: string; input: unknown; content: string }>("select kind, title, input, content from copilot_docs where id = $1 and author_id = $2", [id, u.id]));
  if (!doc) return { error: "Not found" };
  const content = await translate(doc.content, lang);
  const newId = await db(u, async (tx) =>
    (await tx.one<{ id: string }>(
      "insert into copilot_docs (institution_id, author_id, kind, title, input, content, language) values ($1,$2,$3,$4,$5,$6,$7) returning id",
      [u.institutionId, u.id, doc.kind, `${doc.title} (${LANGUAGES[lang]})`, JSON.stringify(doc.input), content, lang],
    ))!.id,
  );
  redirect(`/app/copilot/${newId}`);
}

export async function updateDoc(id: string, form: FormData) {
  const u = await requireUser("teacher", "hod", "principal");
  await db(u, (tx) => tx.q("update copilot_docs set content = $3 where id = $1 and author_id = $2", [id, u.id, String(form.get("content") ?? "")]));
  redirect(`/app/copilot/${id}`);
}
