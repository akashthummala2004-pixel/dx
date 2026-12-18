import "server-only";
import { chatJson } from "./ai";

export type QType = "mcq" | "true_false" | "short";
export const BLOOMS = ["remember", "understand", "apply", "analyze", "evaluate", "create"] as const;
export type Bloom = (typeof BLOOMS)[number];

export interface GenQuestion {
  type: QType;
  stem: string;
  options: string[] | null;
  answer: string;
  explanation: string;
  bloom: Bloom;
  difficulty: 1 | 2 | 3;
  topicId: string | null;
  coId: string | null;
}

export interface GenInput {
  text: string;
  subject: string;
  grade: string;
  kind: "school" | "college";
  board?: string | null;
  topics: { id: string; name: string; chapter: string }[];
  cos: { id: string; code: string; description: string }[];
  count: number;
  types: QType[];
  bloomMix: "balanced" | "foundational" | "higher_order";
}

const MAX_CHARS = 14_000;

export async function generateQuestions(input: GenInput): Promise<{ questions: GenQuestion[]; offline: boolean }> {
  const text = input.text.replace(/\s+/g, " ").slice(0, MAX_CHARS);
  const level =
    input.kind === "school"
      ? `${input.grade} (${input.board ?? "CBSE"} board, NCERT-aligned)`
      : `${input.grade} (university level, Outcome-Based Education)`;
  const bloomGuide = {
    balanced: "about 30% remember/understand, 40% apply, 30% analyze/evaluate",
    foundational: "mostly remember/understand with some apply",
    higher_order: "mostly apply/analyze/evaluate, few recall questions",
  }[input.bloomMix];

  const out = await chatJson<{ questions: Record<string, unknown>[] }>(
    [
      {
        role: "system",
        content: `You are an expert Indian ${input.kind === "school" ? "school teacher and board examiner" : "university professor and NBA/NAAC assessment designer"}.
Write exam-quality questions strictly from the SOURCE text. Never invent facts that are not supported by the source.
Return JSON: {"questions":[{"type":"mcq|true_false|short","stem":"…","options":["…"] (4 for mcq, ["True","False"] for true_false, null for short),"answer":"exact correct option text, or a model answer for short","explanation":"1-2 lines why","bloom":"remember|understand|apply|analyze|evaluate|create","difficulty":1|2|3,"topic":"one topic name from TOPICS or null","co":"one CO code from COS or null"}]}
Rules: distractors must be plausible and the same length/style as the answer; no "all of the above"; one unambiguous correct answer; use ₹, metric units and Indian context where natural.`,
      },
      {
        role: "user",
        content: `SUBJECT: ${input.subject}
LEVEL: ${level}
COUNT: ${input.count}
TYPES: ${input.types.join(", ")}
BLOOM MIX: ${bloomGuide}
TOPICS: ${input.topics.map((t) => `${t.chapter} › ${t.name}`).join(" | ") || "none"}
COS: ${input.cos.map((c) => `${c.code}: ${c.description}`).join(" | ") || "none"}

SOURCE:
${text}`,
      },
    ],
    { temperature: 0.5, maxTokens: 6000 },
  );

  if (!out) return { questions: offlineQuestions(input, text), offline: true };

  const qs: GenQuestion[] = [];
  for (const raw of out.questions ?? []) {
    const type = (["mcq", "true_false", "short"].includes(String(raw.type)) ? raw.type : "mcq") as QType;
    const options = Array.isArray(raw.options) ? raw.options.map(String).filter(Boolean) : null;
    const answer = String(raw.answer ?? "").trim();
    const stem = String(raw.stem ?? "").trim();
    if (!stem || !answer) continue;
    if (type !== "short" && (!options || options.length < 2)) continue;
    const fixedAnswer = type === "short" ? answer : matchOption(options!, answer);
    if (fixedAnswer == null) continue;
    const bloom = (BLOOMS as readonly string[]).includes(String(raw.bloom)) ? (raw.bloom as Bloom) : "understand";
    const d = Number(raw.difficulty);
    qs.push({
      type,
      stem,
      options: type === "short" ? null : options,
      answer: fixedAnswer,
      explanation: String(raw.explanation ?? ""),
      bloom,
      difficulty: (d === 1 || d === 3 ? d : 2) as 1 | 2 | 3,
      topicId: matchTopic(input.topics, String(raw.topic ?? ""), stem),
      coId: input.cos.find((c) => c.code.toLowerCase() === String(raw.co ?? "").toLowerCase())?.id ?? null,
    });
  }
  return { questions: qs, offline: false };
}

function matchOption(options: string[], answer: string) {
  const a = answer.toLowerCase().replace(/^[a-d][).:]\s*/, "");
  return (
    options.find((o) => o.toLowerCase() === a) ??
    options.find((o) => o.toLowerCase().includes(a) || a.includes(o.toLowerCase())) ??
    (/^[a-d]$/i.test(answer.trim()) ? options["abcd".indexOf(answer.trim().toLowerCase())] : undefined) ??
    null
  );
}

const STOP = new Set(
  "the a an and or of to in on for with is are was were be been by as at from that this these those it its into than then which who whom what when where why how can will would should could may might also such their there they them his her our your we you i".split(
    " ",
  ),
);
const words = (s: string) => s.toLowerCase().match(/[a-z][a-z-]{2,}/g)?.filter((w) => !STOP.has(w)) ?? [];

export function matchTopic(topics: GenInput["topics"], name: string, stem: string): string | null {
  if (!topics.length) return null;
  const n = name.toLowerCase();
  if (n) {
    const exact = topics.find((t) => n.includes(t.name.toLowerCase()) || t.name.toLowerCase().includes(n.split("›").pop()!.trim()));
    if (exact) return exact.id;
  }
  const sw = new Set(words(stem + " " + name));
  let best: { id: string; s: number } | null = null;
  for (const t of topics) {
    const s = words(t.name + " " + t.chapter).filter((w) => sw.has(w)).length;
    if (s > 0 && (!best || s > best.s)) best = { id: t.id, s };
  }
  return best?.id ?? null;
}

/** Heuristic generator used when no AI provider is configured. */
function offlineQuestions(input: GenInput, text: string): GenQuestion[] {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 40 && s.length < 260 && !/^(fig|table|exercise)/i.test(s));
  // key terms = frequent long words / numbers
  const freq = new Map<string, number>();
  for (const w of words(text)) if (w.length > 5) freq.set(w, (freq.get(w) ?? 0) + 1);
  const terms = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 60).map(([w]) => w);
  const out: GenQuestion[] = [];
  const used = new Set<string>();
  for (const s of sentences) {
    if (out.length >= input.count) break;
    const lower = s.toLowerCase();
    const term = terms.find((t) => lower.includes(t) && !used.has(t));
    if (!term) continue;
    used.add(term);
    const wantTF = input.types.includes("true_false") && (out.length % 3 === 2 || !input.types.includes("mcq"));
    const topicId = matchTopic(input.topics, "", s);
    if (wantTF) {
      const swap = terms.find((t) => t !== term && !lower.includes(t));
      const isTrue = out.length % 2 === 0 || !swap;
      out.push({
        type: "true_false",
        stem: isTrue ? s : s.replace(new RegExp(term, "i"), swap!),
        options: ["True", "False"],
        answer: isTrue ? "True" : "False",
        explanation: `Source: “${s}”`,
        bloom: "remember", difficulty: 1, topicId, coId: null,
      });
    } else if (input.types.includes("mcq")) {
      const distractors = terms.filter((t) => t !== term && !lower.includes(t)).sort(() => Math.random() - 0.5).slice(0, 3);
      if (distractors.length < 3) continue;
      const options = [term, ...distractors].sort(() => Math.random() - 0.5);
      out.push({
        type: "mcq",
        stem: s.replace(new RegExp(`\\b${term}\\b`, "i"), "_____") + " (Fill in the blank)",
        options, answer: term,
        explanation: `Source: “${s}”`,
        bloom: "remember", difficulty: 1, topicId, coId: null,
      });
    } else {
      out.push({
        type: "short",
        stem: `Explain in your own words: what does the text say about “${term}”?`,
        options: null, answer: s, explanation: "Model answer taken from the source.",
        bloom: "understand", difficulty: 2, topicId, coId: null,
      });
    }
  }
  return out;
}

/** Grade a short answer (0..1) with feedback. Offline: keyword overlap. */
export async function gradeShort(stem: string, modelAnswer: string, response: string) {
  if (!response.trim()) return { score: 0, feedback: "No answer given." };
  const out = await chatJson<{ score: number; feedback: string }>(
    [
      {
        role: "system",
        content:
          'You grade student short answers fairly, like an Indian board examiner. Give partial credit for correct key ideas even with weak English. Return JSON {"score": 0 to 1 in steps of 0.25, "feedback": "one encouraging sentence naming what was missing"}.',
      },
      { role: "user", content: `QUESTION: ${stem}\nMODEL ANSWER: ${modelAnswer}\nSTUDENT ANSWER: ${response}` },
    ],
    { temperature: 0 },
  ).catch(() => null);
  if (out && typeof out.score === "number") return { score: Math.max(0, Math.min(1, out.score)), feedback: out.feedback ?? "" };
  const key = new Set(words(modelAnswer).filter((w) => w.length > 4));
  const hit = words(response).filter((w) => key.has(w));
  const ratio = key.size ? new Set(hit).size / key.size : 0;
  const score = Math.round(Math.min(1, ratio * 1.6) * 4) / 4;
  return { score, feedback: score >= 0.75 ? "Good, you covered the key ideas." : `Include key ideas such as: ${[...key].slice(0, 4).join(", ")}.` };
}
