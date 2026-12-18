"use server";

import { requireUser, db } from "@/lib/auth";
import { chat } from "@/lib/ai";

export type PracticeResult =
  | { status: "correct"; explanation: string | null }
  | { status: "hint"; hint: string }
  | { status: "wrong"; answer: string; explanation: string | null };

/** Grade one adaptive-practice answer. First wrong try → Socratic hint; second → reveal. */
export async function answerPractice(questionId: string, response: string, tryNo: number): Promise<PracticeResult> {
  const u = await requireUser("student");
  const q = await db(u, (tx) =>
    tx.one<{ id: string; stem: string; options: string[] | null; answer: string; explanation: string | null; topic_id: string | null; subject_id: string; type: string }>(
      "select id, stem, options, answer, explanation, topic_id, subject_id, type from questions where id = $1 and status = 'approved'", [questionId]),
  );
  if (!q) throw new Error("Question not found");
  const correct = response.trim().toLowerCase() === q.answer.trim().toLowerCase();

  if (!correct && tryNo === 1) {
    const hint =
      (await chat(
        [
          { role: "system", content: "You are a Socratic tutor. The student chose a wrong option. In at most 2 short sentences, give ONE hint that helps them reason toward the answer. Never state or reveal the correct option or the final value. Do not mention option letters." },
          { role: "user", content: `Question: ${q.stem}\nOptions: ${(q.options ?? []).join(" | ")}\nCorrect: ${q.answer}\nStudent chose: ${response}` },
        ],
        { temperature: 0.3, maxTokens: 120 },
      ).catch(() => null)) ??
      `Not quite. Think about why "${response}" might not fit: re-read the key words in the question and recall the rule from this chapter before trying again.`;
    return { status: "hint", hint: hint.trim() };
  }

  await db(u, async (tx) => {
    let at = await tx.one<{ id: string }>(
      "select id from attempts where student_id = $1 and subject_id = $2 and mode = 'practice' and started_at::date = current_date limit 1",
      [u.id, q.subject_id],
    );
    if (!at)
      at = await tx.one<{ id: string }>(
        "insert into attempts (institution_id, student_id, subject_id, mode, submitted_at, score, max_score) values ($1,$2,$3,'practice',now(),0,0) returning id",
        [u.institutionId, u.id, q.subject_id],
      );
    // a correct answer on the 2nd try earns half credit
    const score = correct ? (tryNo === 1 ? 1 : 0.5) : 0;
    await tx.q(
      `insert into responses (institution_id, attempt_id, student_id, question_id, topic_id, response, is_correct, score, max_score)
       values ($1,$2,$3,$4,$5,$6,$7,$8,1)`,
      [u.institutionId, at!.id, u.id, q.id, q.topic_id, response, correct && tryNo === 1, score],
    );
    await tx.q("update attempts set score = score + $2, max_score = max_score + 1, submitted_at = now() where id = $1", [at!.id, score]);
  });
  return correct ? { status: "correct", explanation: q.explanation } : { status: "wrong", answer: q.answer, explanation: q.explanation };
}
