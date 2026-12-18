"use server";

import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireUser, db, audit } from "@/lib/auth";
import { bulkInsert } from "@/lib/db";
import { authorSubjects } from "@/lib/queries";
import { matchTopic } from "@/lib/qgen";
import { ncertChapters, ncertMatch, ncertQuestions } from "@/lib/ncert";

type State = { error?: string; message?: string } | null;
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * Imports the chosen NCERT chapters into a subject as DRAFT questions, mapped to the subject's
 * own sub-topics. Optionally creates missing chapters in the syllabus first. Re-importing skips
 * questions that are already there (stable source_ref).
 */
export async function importNcert(subjectId: string, _: State, form: FormData): Promise<State> {
  const u = await requireUser("teacher", "hod", "principal");
  const chosen = form.getAll("chapter").map(Number).filter((n) => Number.isInteger(n));
  if (!chosen.length) return { error: "Tick at least one chapter." };
  const addSyllabus = form.get("add_syllabus") === "on";
  try {
    const result = await db(u, async (tx) => {
      const subject = (await authorSubjects(u, tx)).find((s) => s.id === subjectId);
      if (!subject) throw new Error("You can only import into subjects you teach.");
      const match = ncertMatch(subject.name, subject.grade);
      if (!match) throw new Error("No NCERT book matches this subject.");
      const allowed = new Map(ncertChapters(match.cls, match.subjects).map((c) => [c.id, c]));
      const chapters = chosen.filter((id) => allowed.has(id)).map((id) => allowed.get(id)!);
      if (!chapters.length) throw new Error("Those chapters don't belong to this subject.");

      const loadTopics = () => tx.q<{ id: string; name: string; chapter: string }>(
        `select t.id, t.name, c.name as chapter from topics t join topics c on c.id = t.parent_id
         where t.subject_id = $1 order by c.position, t.position`, [subjectId]);
      let topics = await loadTopics();
      let created = 0;
      if (addSyllabus || topics.length === 0) {
        const existing = new Set((await tx.q<{ name: string }>("select name from topics where subject_id = $1 and parent_id is null", [subjectId])).map((r) => norm(r.name)));
        const base = (await tx.one<{ p: number }>("select coalesce(max(position) + 1, 0)::int as p from topics where subject_id = $1 and parent_id is null", [subjectId]))!.p;
        for (const ch of chapters) {
          if (existing.has(norm(ch.name))) continue;
          const row = await tx.one<{ id: string }>(
            "insert into topics (institution_id, subject_id, parent_id, name, position) values ($1,$2,null,$3,$4) returning id",
            [u.institutionId, subjectId, ch.name, base + ch.order]);
          await tx.q("insert into topics (institution_id, subject_id, parent_id, name, position) values ($1,$2,$3,$4,0)", [u.institutionId, subjectId, row!.id, ch.name]);
          existing.add(norm(ch.name));
          created++;
        }
        if (created) topics = await loadTopics();
      }

      const qs = ncertQuestions(chapters.map((c) => c.id));
      const ref = (q: string) => "ncert:" + crypto.createHash("sha1").update(q).digest("hex").slice(0, 20);
      const have = new Set((await tx.q<{ source_ref: string }>(
        "select source_ref from questions where subject_id = $1 and source_ref = any($2::text[])", [subjectId, qs.map((q) => ref(q.q))])).map((r) => r.source_ref));
      const rows = [];
      for (const q of qs) {
        const r = ref(q.q);
        if (have.has(r)) continue;
        have.add(r);
        const inChapter = topics.filter((t) => norm(t.chapter) === norm(q.chapter.name) || norm(t.chapter).includes(norm(q.chapter.name)) || norm(q.chapter.name).includes(norm(t.chapter)));
        const topicId = matchTopic(inChapter.length ? inChapter : topics, inChapter.length ? "" : q.chapter.name, q.q) ?? inChapter[0]?.id ?? null;
        rows.push({
          institution_id: u.institutionId, subject_id: subjectId, topic_id: topicId, type: "short", stem: q.q, options: null, answer: q.a,
          explanation: q.x ? `NCERT (${q.chapter.name}): ${q.x.length > 600 ? q.x.slice(0, 600) + "…" : q.x}` : null, bloom: q.b, difficulty: q.d, language: q.l,
          status: "draft", source: "ncert", source_ref: r, created_by: u.id,
        });
      }
      await bulkInsert(tx, "questions", rows);
      await audit(u, tx, "questions.ncert_import", { subjectId, chapters: chapters.length, questions: rows.length });
      return { imported: rows.length, skipped: qs.length - rows.length, created, mapped: rows.filter((r) => r.topic_id).length };
    });
    revalidatePath("/app/questions");
    revalidatePath("/app/admin/subjects");
    if (!result.imported)
      return { message: `Nothing new: all ${result.skipped} questions from these chapters are already in your bank.` + (result.created ? ` Added ${result.created} chapters to the syllabus.` : "") };
    return {
      message: `Imported ${result.imported} NCERT questions as drafts${result.skipped ? ` (${result.skipped} already in the bank)` : ""}; ${result.mapped} matched to a sub-topic.` +
        (result.created ? ` Added ${result.created} chapters to the syllabus.` : "") + " Review the model answers, then approve.",
    };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
