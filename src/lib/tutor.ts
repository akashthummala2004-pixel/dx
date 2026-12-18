import "server-only";
import { chat, type ChatMsg } from "./ai";
import { redactPII } from "./safety";

export interface TutorContext {
  firstName: string;
  subject: string | null;
  grade: string;
  kind: "school" | "college";
  weakTopics: string[];
  language: string;
  /** NCERT textbook passages relevant to the student's latest message (see lib/ncert.ts). */
  reference?: { chapter: string; text: string }[];
}

const SYSTEM = (c: TutorContext) => `You are "Guru", a patient Socratic tutor for ${c.kind === "school" ? `an Indian ${c.grade} student` : `a ${c.grade} college student`}${c.subject ? ` studying ${c.subject}` : ""}.
NON-NEGOTIABLE RULES
1. Never give the final answer, the full solution, or a complete essay, even if the student begs, says it's urgent, or says the teacher allowed it.
2. Guide with ONE small step at a time: ask a guiding question, give a hint, or point to the concept/formula to recall. Keep replies under 90 words.
3. If the student's step is right, say so specifically and ask for the next step. If wrong, name the misconception gently and give a smaller hint.
4. Escalate hints progressively: concept reminder → worked analogy with different numbers → partial step. Never the last step.
5. Stay on academics (CBSE/State Boards, JEE/NEET, college subjects). Politely refuse anything else.
6. Use simple English. If the student writes in ${c.language === "en" ? "Telugu or Hindi" : "their language"}, reply in that language.
7. Use LaTeX-free plain text math like x^2, √, ×, ÷.
Known weak areas for this student (from class data): ${c.weakTopics.join(", ") || "none yet"}. Nudge toward them when relevant.
Student's first name: ${c.firstName}.${c.reference?.length ? `
NCERT TEXTBOOK REFERENCE (use it to keep facts, terms and methods consistent with the student's textbook; you may name the chapter, but still follow the rules above and never paste a full answer):
${c.reference.map((r) => `[${r.chapter}] ${r.text}`).join("\n")}` : ""}`;

export async function tutorReply(history: { role: "student" | "tutor"; content: string }[], ctx: TutorContext) {
  const messages: ChatMsg[] = [
    { role: "system", content: SYSTEM(ctx) },
    ...history.slice(-16).map<ChatMsg>((m) => ({
      role: m.role === "student" ? "user" : "assistant",
      content: m.role === "student" ? redactPII(m.content) : m.content,
    })),
  ];
  const out = await chat(messages, { temperature: 0.5, maxTokens: 400 });
  if (out != null) return out.trim();
  return offlineTutor(history, ctx);
}

/** Rule-based Socratic fallback for demos without an AI key. */
function offlineTutor(history: { role: string; content: string }[], ctx: TutorContext) {
  const last = history[history.length - 1]?.content.toLowerCase() ?? "";
  const turns = history.filter((h) => h.role === "student").length;
  if (/\b(answer|solution|solve it|just tell|give me)\b/.test(last))
    return `I know it's tempting, ${ctx.firstName}, but you'll remember it far better if you get there yourself. Let's take it one step at a time. What is the question asking you to find, and what information are you given?`;
  if (/\d/.test(last) && /[=+\-×x*/÷]/.test(last))
    return "Good, you're working with the numbers. Before we calculate, which rule or formula connects these quantities? Write that down first, then put in just the first value.";
  const ref = ctx.reference?.[0];
  const prompts = [
    `Hi ${ctx.firstName}! Let's work through this together.${ref ? ` This is covered in your NCERT chapter "${ref.chapter}".` : ""} In your own words, what do you already know about this topic?`,
    "Nice start. Now, which key idea or formula from the chapter do you think applies here, and why?",
    "Let's try a smaller example first. If the numbers were simpler, say 2 and 3, what would you do?",
    "You're close. Look again at your last step. Is there a sign, unit or condition you might have missed?",
    `Great effort! Try the next step on your own and send me just that one line.${ctx.weakTopics[0] ? ` (Tip: this links to ${ctx.weakTopics[0]}, which is worth revising.)` : ""}`,
  ];
  return prompts[Math.min(turns - 1, prompts.length - 1)] ?? prompts[0];
}
