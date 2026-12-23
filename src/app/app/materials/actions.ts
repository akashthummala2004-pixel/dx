"use server";

import { redirect } from "next/navigation";
import { requireUser, db, audit } from "@/lib/auth";
import { generateQuestions, type QType } from "@/lib/qgen";
import { extractPdf } from "@/lib/pdf";
import { describeImage, visionProvider } from "@/lib/ai";

export async function uploadMaterial(_: unknown, form: FormData) {
  const u = await requireUser("teacher", "hod", "principal");
  const subjectId = String(form.get("subject_id") ?? "");
  const file = form.get("file");
  let text = String(form.get("text") ?? "").trim();
  let filename: string | null = null;
  let pages: number | null = null;

  let note: string | undefined;
  if (file instanceof File && file.size > 0) {
    filename = file.name;
    const buf = new Uint8Array(await file.arrayBuffer());
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".txt")) {
      text = new TextDecoder().decode(buf);
    } else if (/\.(jpe?g|png|webp)$/.test(lower)) {
      // photo of a worksheet / textbook page
      if (!visionProvider()) return { error: "Reading photos needs an AI provider with vision (set GEMINI_API_KEY)." };
      const mime = lower.endsWith(".png") ? "image/png" : lower.endsWith(".webp") ? "image/webp" : "image/jpeg";
      try {
        text = (await describeImage("Transcribe all text on this textbook/worksheet page exactly (keep numbering, equations as plain text, tables as markdown). For each diagram add a line \"[Figure: …]\" describing it and its labels. Output only the transcription.", `data:${mime};base64,${Buffer.from(buf).toString("base64")}`)) ?? "";
      } catch (e) {
        return { error: (e as Error).message };
      }
      pages = 1;
    } else {
      try {
        const out = await extractPdf(buf, { diagrams: form.get("diagrams") === "on" });
        pages = out.pages;
        text = out.text;
        note = out.note;
      } catch (e) {
        return { error: `Could not read that PDF: ${(e as Error).message}` };
      }
    }
  }
  text = text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (text.length < 200)
    return { error: note ?? "Not enough text found (need at least ~200 characters). Paste the text, or upload a clearer scan." };

  const title = String(form.get("title") ?? "").trim() || filename?.replace(/\.(pdf|txt)$/i, "") || "Untitled material";
  const id = await db(u, async (tx) => {
    const ok = await tx.one("select 1 from subjects where id = $1", [subjectId]);
    if (!ok) throw new Error("Unknown subject");
    const r = await tx.one<{ id: string }>(
      `insert into materials (institution_id, subject_id, uploaded_by, title, filename, page_count, content)
       values ($1,$2,$3,$4,$5,$6,$7) returning id`,
      [u.institutionId, subjectId, u.id, title, filename, pages, text],
    );
    await audit(u, tx, "material.upload", { title, chars: text.length });
    return r!.id;
  });
  redirect(`/app/materials/${id}`);
}

export async function generateFromMaterial(materialId: string, _: unknown, form: FormData) {
  const u = await requireUser("teacher", "hod", "principal");
  const count = Math.max(3, Math.min(30, Number(form.get("count") ?? 10)));
  const types = form.getAll("types").map(String).filter((t): t is QType => ["mcq", "true_false", "short"].includes(t));
  const bloomMix = (String(form.get("bloom") ?? "balanced") as "balanced" | "foundational" | "higher_order");
  const chapterId = String(form.get("chapter") ?? "");
  if (!types.length) return { error: "Choose at least one question type." };

  const ctx = await db(u, async (tx) => {
    const m = await tx.one<{ id: string; content: string; subject_id: string; subject: string; grade: string; kind: "school" | "college"; board: string | null }>(
      `select m.id, m.content, m.subject_id, s.name as subject, s.grade, i.kind, i.board
       from materials m join subjects s on s.id = m.subject_id join institutions i on i.id = m.institution_id where m.id = $1`,
      [materialId],
    );
    if (!m) return null;
    const topics = await tx.q<{ id: string; name: string; chapter: string }>(
      `select t.id, t.name, c.name as chapter from topics t join topics c on c.id = t.parent_id
       where t.subject_id = $1 and ($2 = '' or c.id::text = $2) order by c.position, t.position`,
      [m.subject_id, chapterId],
    );
    const cos = await tx.q<{ id: string; code: string; description: string }>("select id, code, description from course_outcomes where subject_id = $1 order by code", [m.subject_id]);
    return { m, topics, cos };
  });
  if (!ctx) return { error: "Material not found." };

  let result;
  try {
    result = await generateQuestions({
      text: ctx.m.content, subject: ctx.m.subject, grade: ctx.m.grade, kind: ctx.m.kind, board: ctx.m.board,
      topics: ctx.topics, cos: ctx.cos, count, types, bloomMix,
    });
  } catch (e) {
    return { error: (e as Error).message };
  }
  if (!result.questions.length) return { error: "No questions could be generated from this text. Try a longer excerpt." };

  await db(u, async (tx) => {
    for (const q of result.questions)
      await tx.q(
        `insert into questions (institution_id, subject_id, topic_id, material_id, co_id, type, stem, options, answer, explanation, bloom, difficulty, status, source, created_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'draft','ai',$13)`,
        [u.institutionId, ctx.m.subject_id, q.topicId, materialId, q.coId, q.type, q.stem, q.options ? JSON.stringify(q.options) : null, q.answer, q.explanation, q.bloom, q.difficulty, u.id],
      );
    await audit(u, tx, "questions.generated", { materialId, count: result.questions.length, offline: result.offline });
  });
  redirect(`/app/questions?material=${materialId}&status=draft${result.offline ? "&offline=1" : ""}`);
}
