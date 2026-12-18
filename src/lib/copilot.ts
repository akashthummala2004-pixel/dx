import "server-only";
import { chat } from "./ai";

export const COPILOT_KINDS = {
  lesson_plan: { label: "Lesson plan", hint: "40-minute period plan with objectives, activities, checks for understanding" },
  worksheet: { label: "Differentiated worksheet", hint: "Three tiers: support, core, challenge, plus answer key" },
  rubric: { label: "Rubric", hint: "Criteria × 4 performance levels for a project or answer" },
  slides: { label: "Lecture slides outline", hint: "Slide-by-slide titles, bullets and speaker notes" },
  remedial: { label: "Remedial plan", hint: "Re-teach plan for a weak sub-topic from the gap heatmap" },
} as const;
export type CopilotKind = keyof typeof COPILOT_KINDS;

export interface CopilotInput {
  kind: CopilotKind;
  subject: string;
  grade: string;
  topic: string;
  board: string;
  duration: string;
  notes: string;
  institutionKind: "school" | "college";
}

const INSTRUCTIONS: Record<CopilotKind, string> = {
  lesson_plan: `Write a lesson plan with these sections: Learning objectives (measurable, Bloom-tagged), Prior knowledge check (2 quick questions), Teaching sequence as a table (Time | Teacher does | Students do | Resources), one Activity using low-cost classroom materials, Exit ticket (3 questions with answers), Homework, Differentiation notes (support and extension), and NEP 2020 / competency link.`,
  worksheet: `Write a differentiated worksheet with three clearly headed tiers: "Tier 1: Support" (5 scaffolded questions with hints), "Tier 2: Core" (6 board-style questions), "Tier 3: Challenge" (3 HOTS/competency questions). Use Indian context (₹, cricket, monsoon, local markets) where natural. End with a complete Answer key.`,
  rubric: `Write an analytic rubric as a markdown table: 4–5 criteria (rows) × 4 levels (Exemplary 4, Proficient 3, Developing 2, Beginning 1) with concrete, observable descriptors. Add a scoring guide and two lines of student-friendly "how to score high" tips.`,
  slides: `Write a lecture slide deck outline of 10–14 slides. For each: "### Slide N: Title", 3–5 concise bullets, and "Speaker notes:" with what to say and one question to ask the class. Include a recap slide and a 3-question quiz slide with answers in the notes.`,
  remedial: `Write a remedial re-teach plan for students who are weak in this sub-topic: Likely misconceptions (with why students make them), a 15-minute re-teach script using a different approach than the textbook, 5 graded practice questions (easy → medium) with answers, and a 2-question check to confirm mastery.`,
};

export async function runCopilot(input: CopilotInput): Promise<{ content: string; offline: boolean }> {
  const audience =
    input.institutionKind === "school"
      ? `${input.grade}, ${input.board} board (NCERT-aligned where applicable)`
      : `${input.grade} (university syllabus, OBE with COs)`;
  const out = await chat(
    [
      {
        role: "system",
        content: `You are an expert Indian ${input.institutionKind === "school" ? "school" : "college"} instructional designer who produces ready-to-use classroom material. Output clean GitHub-flavoured markdown only, starting with a level-1 heading. Be accurate to the syllabus. No preamble, no closing chatter.`,
      },
      {
        role: "user",
        content: `${INSTRUCTIONS[input.kind]}

Subject: ${input.subject}
Audience: ${audience}
Topic: ${input.topic}
Duration / length: ${input.duration || "standard"}
Teacher's notes: ${input.notes || "none"}`,
      },
    ],
    { temperature: 0.6, maxTokens: 5000 },
  );
  if (out != null) return { content: out.trim(), offline: false };
  return { content: offlineTemplate(input), offline: true };
}

function offlineTemplate(i: CopilotInput) {
  const head = `# ${COPILOT_KINDS[i.kind].label}: ${i.topic}\n\n**Subject:** ${i.subject} · **Class:** ${i.grade} · **Board:** ${i.board} · **Duration:** ${i.duration || "40 min"}\n\n> Offline template. Set GROQ_API_KEY (or OLLAMA_BASE_URL) to generate full syllabus-aligned content.\n\n`;
  switch (i.kind) {
    case "lesson_plan":
      return (
        head +
        `## Learning objectives\n- Recall the key terms of ${i.topic} *(remember)*\n- Explain ${i.topic} with an everyday example *(understand)*\n- Solve 3 standard problems on ${i.topic} *(apply)*\n\n## Prior knowledge check\n1. What do you already know about ${i.topic}?\n2. Where have you seen it outside school?\n\n## Teaching sequence\n| Time | Teacher does | Students do | Resources |\n|---|---|---|---|\n| 0–5 | Hook question | Pair discussion | Board |\n| 5–20 | Explain concept with 2 worked examples | Note-taking, answer prompts | Textbook |\n| 20–32 | Group activity | Solve in groups of 4 | Worksheet |\n| 32–40 | Exit ticket | Individual answers | Slips |\n\n## Exit ticket\n1. Define ${i.topic}.\n2. Give one example.\n3. Solve one short problem.\n\n## Differentiation\n- **Support:** worked example with steps hidden one at a time\n- **Extension:** create your own problem and swap with a partner\n`
      );
    case "worksheet":
      return head + `## Tier 1: Support\n1. Fill in the blank about ${i.topic}…\n\n## Tier 2: Core\n1. Board-style question on ${i.topic}…\n\n## Tier 3: Challenge\n1. HOTS question applying ${i.topic} to a real situation…\n\n## Answer key\n…\n`;
    case "rubric":
      return head + `| Criteria | Exemplary (4) | Proficient (3) | Developing (2) | Beginning (1) |\n|---|---|---|---|---|\n| Concept accuracy | Fully accurate | Minor slips | Some errors | Major errors |\n| Reasoning / steps | All steps justified | Most steps | Few steps | No steps |\n| Use of examples | Original & apt | Apt | Generic | None |\n| Presentation | Clear & neat | Mostly clear | Hard to follow | Unclear |\n`;
    case "slides":
      return head + Array.from({ length: 6 }, (_, k) => `### Slide ${k + 1}: ${["Title", "Why it matters", "Key idea", "Worked example", "Common mistakes", "Recap & quiz"][k]}\n- …\n\nSpeaker notes: …\n`).join("\n");
    case "remedial":
      return head + `## Likely misconceptions\n- …\n\n## 15-minute re-teach\n1. Start from a concrete example…\n\n## Practice (easy → medium)\n1. …\n\n## Mastery check\n1. …\n`;
  }
}
