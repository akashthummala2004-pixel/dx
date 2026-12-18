"use server";

import { revalidatePath } from "next/cache";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { chat } from "@/lib/ai";
import { attendanceSummary, studentContext, studentMastery } from "@/lib/queries";

export async function draftRemarks(studentId: string) {
  const u = await requireUser("teacher", "hod", "principal", "management");
  const d = await db(u, async (tx) => {
    const ctx = await studentContext(tx, studentId);
    if (!ctx || !(await visibleSectionIds(u, tx)).includes(ctx.section_id)) return null;
    return { ctx, mastery: await studentMastery(tx, studentId), att: await attendanceSummary(tx, studentId) };
  });
  if (!d) return { error: "Not allowed" };
  const first = d.ctx.name.split(" ")[0];
  const sorted = [...d.mastery].sort((a, b) => b.mastery - a.mastery);
  const facts = `Student: ${first}. Class: ${d.ctx.section}. Attendance last 30 days: ${d.att?.present}/${d.att?.days} present.
Strongest: ${sorted.slice(0, 3).map((m) => `${m.topic} (${m.mastery}%)`).join(", ")}.
Weakest: ${sorted.slice(-3).map((m) => `${m.topic} (${m.mastery}%)`).join(", ")}.`;
  const out = await chat(
    [
      { role: "system", content: "You write Holistic Progress Card remarks for Indian schools under NEP 2020. Write 4–5 warm, specific, strengths-first sentences addressed to the parent, naming one concrete home-support action. No grades or percentages, no comparisons with other students, no labels. Plain text." },
      { role: "user", content: facts },
    ],
    { temperature: 0.6, maxTokens: 300 },
  ).catch(() => null);
  const content = out?.trim() ??
    `${first} shows real confidence in ${sorted[0]?.topic ?? "class work"}${sorted[1] ? ` and ${sorted[1].topic}` : ""}, and participates sincerely in class. ` +
    `With focused practice, ${first} can grow further in ${sorted.slice(-2).map((m) => m.topic).join(" and ")}. ` +
    `We encourage 15 minutes of daily practice on the school app, and talking at home about what was learnt each day. We are proud of ${first}'s effort this term.`;
  await db(u, (tx) =>
    tx.q("insert into copilot_docs (institution_id, author_id, kind, title, input, content) values ($1,$2,'hpc_remarks',$3,$4,$5)",
      [u.institutionId, u.id, `HPC remarks: ${d.ctx.name}`, JSON.stringify({ student_id: studentId }), content]),
  );
  revalidatePath(`/app/compliance/hpc/${studentId}`);
  return { message: "Remarks drafted. Review before printing." };
}
