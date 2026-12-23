import "server-only";
import { chatJson, describeImage, visionProvider } from "./ai";
import { extractPdf } from "./pdf";

/* ───────────────────────── scanning ───────────────────────── */

const HANDWRITING_PROMPT = `This is a photo or scan of a student's handwritten (or printed) assignment answer sheet.
Transcribe exactly what the student wrote, line by line. Do NOT correct spelling, grammar or facts, and do not
add anything. Keep numbering, equations as plain text (x^2, √, π) and tables as markdown. For a drawn diagram write
"[Diagram: …]" with its labels. If a word is unreadable write [?]. Output only the transcription.`;

export const SCAN_TYPES = ".pdf,.jpg,.jpeg,.png,.webp,.txt";
const MAX_SCAN_BYTES = 15 * 1024 * 1024;

/** Turn an uploaded answer sheet (photo, scanned PDF, typed PDF or .txt) into text. */
export async function readSubmissionFile(file: File): Promise<{ text: string; pages: number; error?: string }> {
  if (file.size > MAX_SCAN_BYTES) return { text: "", pages: 0, error: "That file is over 15 MB. Take the photo at a lower resolution or split the PDF." };
  const name = file.name.toLowerCase();
  const buf = new Uint8Array(await file.arrayBuffer());
  if (name.endsWith(".txt")) return { text: new TextDecoder().decode(buf), pages: 1 };
  if (/\.(jpe?g|png|webp)$/.test(name)) {
    if (!visionProvider()) return { text: "", pages: 0, error: "Reading photos of handwriting needs an AI provider with vision (set GEMINI_API_KEY). The student can type the answer instead." };
    const mime = name.endsWith(".png") ? "image/png" : name.endsWith(".webp") ? "image/webp" : "image/jpeg";
    try {
      const text = (await describeImage(HANDWRITING_PROMPT, `data:${mime};base64,${Buffer.from(buf).toString("base64")}`)) ?? "";
      return { text, pages: 1 };
    } catch (e) {
      return { text: "", pages: 0, error: (e as Error).message };
    }
  }
  if (name.endsWith(".pdf")) {
    try {
      const out = await extractPdf(buf, { prompt: HANDWRITING_PROMPT });
      return { text: out.text, pages: out.pages, error: out.text.trim().length < 20 ? out.note ?? "No writing could be read from that PDF." : undefined };
    } catch (e) {
      return { text: "", pages: 0, error: `Could not read that PDF: ${(e as Error).message}` };
    }
  }
  return { text: "", pages: 0, error: "Upload a photo (JPG/PNG), a PDF or a .txt file." };
}

/* ───────────────────────── automatic marking ───────────────────────── */

export interface MarkResult { marks: number; feedback: string; offline: boolean }

const tokens = (s: string) => s.toLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]+/gu) ?? [];
const STOP = new Set("the a an and or of to in on at for is are was were be been it its this that with as by from which what when how why their there they them these those have has had not but can will would should also into than then about".split(" "));

export async function markSubmission(a: { title: string; instructions: string; modelAnswer: string | null; maxMarks: number; grade: string; subject: string }, text: string): Promise<MarkResult> {
  const max = Number(a.maxMarks);
  if (!text.trim()) return { marks: 0, feedback: "Nothing was submitted.", offline: false };
  const out = await chatJson<{ marks: number; strengths?: string[]; improve?: string[]; summary?: string }>(
    [
      {
        role: "system",
        content: `You are a fair, encouraging Indian ${a.grade} ${a.subject} teacher marking a written assignment out of ${max}.
Mark on content and reasoning against the marking key. Give partial credit for correct ideas even with weak English or spelling,
and never deduct for handwriting transcription marks like [?]. Do not reward length for its own sake.
Return JSON {"marks": number between 0 and ${max} in steps of 0.5, "summary": "one sentence", "strengths": ["…"], "improve": ["specific next step", "…"]}.`,
      },
      {
        role: "user",
        content: `ASSIGNMENT: ${a.title}\nINSTRUCTIONS: ${a.instructions}\nMARKING KEY: ${a.modelAnswer || "(none given: judge accuracy and completeness against the instructions)"}\n\nSTUDENT ANSWER:\n${text.slice(0, 12000)}`,
      },
    ],
    { temperature: 0, maxTokens: 900 },
  ).catch(() => null);
  if (out && typeof out.marks === "number") {
    const marks = Math.max(0, Math.min(max, Math.round(out.marks * 2) / 2));
    const fb = [out.summary, out.strengths?.length ? `**Did well:** ${out.strengths.join("; ")}` : "", out.improve?.length ? `**To improve:** ${out.improve.join("; ")}` : ""].filter(Boolean).join("\n\n");
    return { marks, feedback: fb, offline: false };
  }
  // Offline: coverage of the key's content words, tempered by length.
  const keySrc = a.modelAnswer?.trim() || a.instructions;
  const key = new Set(tokens(keySrc).filter((w) => w.length > 3 && !STOP.has(w)));
  const said = new Set(tokens(text));
  const hit = [...key].filter((w) => said.has(w));
  const coverage = key.size ? hit.length / key.size : 0;
  const lengthFactor = Math.min(1, tokens(text).length / 60);
  const marks = Math.round(Math.min(1, coverage * 1.4) * lengthFactor * max * 2) / 2;
  const missing = [...key].filter((w) => !said.has(w)).slice(0, 6);
  return {
    marks,
    feedback: `Provisional mark from key-word coverage (${Math.round(coverage * 100)}% of the marking key's terms). ${missing.length ? `Not mentioned: ${missing.join(", ")}.` : "All key terms are present."} Please review.`,
    offline: true,
  };
}

/* ───────────────────────── integrity: AI-writing signal ───────────────────────── */

export interface AiSignal { score: number | null; level: "low" | "medium" | "high" | "unknown"; signals: string[] }

const AI_PHRASES = [
  "delve", "moreover", "furthermore", "additionally", "in conclusion", "in summary", "it is important to note", "it is worth noting",
  "plays a crucial role", "plays a vital role", "plays a pivotal role", "a testament to", "multifaceted", "pivotal", "foster",
  "landscape", "realm", "intricate", "underscore", "seamless", "nuanced", "tapestry", "showcasing", "encompasses", "paramount",
  "overall,", "ultimately,", "in today's world", "navigate the", "a myriad of", "it can be concluded", "serves as a", "holistic",
];
const OPENERS = /^(moreover|furthermore|additionally|however|overall|in conclusion|firstly|secondly|thirdly|lastly|ultimately|consequently|therefore|thus|in summary)\b/i;
const INFORMAL = /\b(dont|cant|wont|isnt|doesnt|didnt|im|ive|u|ur|coz|bcoz|bcz|becoz|wanna|gonna|thats|whats|alot|ok|sry|pls|plz|thru|tho)\b/gi;

export interface StyleProfile { avgSentence: number; avgWord: number }

export function styleOf(text: string): StyleProfile | null {
  const words = tokens(text);
  const sentences = text.split(/(?<=[.!?])\s+|\n{2,}/).map((s) => s.trim()).filter((s) => tokens(s).length > 0);
  if (words.length < 40 || !sentences.length) return null;
  return { avgSentence: words.length / sentences.length, avgWord: words.reduce((s, w) => s + w.length, 0) / words.length };
}

/** Explainable, offline heuristic. Returns a 0..1 likelihood and the reasons behind it. */
export function aiHeuristic(text: string, prior: StyleProfile[] = []): AiSignal & { words: number } {
  const words = tokens(text);
  const n = words.length;
  const signals: string[] = [];
  if (n < 60) return { score: null, level: "unknown", signals: ["Too short to judge (under 60 words)."], words: n };

  const sentences = text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => tokens(s).length >= 2);
  const lens = sentences.map((s) => tokens(s).length);
  const mean = lens.reduce((s, x) => s + x, 0) / Math.max(1, lens.length);
  const sd = Math.sqrt(lens.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, lens.length));
  const cv = mean ? sd / mean : 0;
  const lower = ` ${text.toLowerCase()} `;
  const phraseHits = AI_PHRASES.filter((p) => lower.includes(p));
  const phraseRate = (AI_PHRASES.reduce((s, p) => s + (lower.split(p).length - 1), 0) / n) * 100;
  const openerFrac = sentences.filter((s) => OPENERS.test(s)).length / Math.max(1, sentences.length);
  const formatting = /\*\*[^*]+\*\*|^#{1,4} |—/m.test(text);
  const longRatio = words.filter((w) => w.length >= 10).length / n;
  const informal = (text.match(INFORMAL) ?? []).length;
  const lowerStarts = sentences.filter((s) => /^[a-z]/.test(s)).length / Math.max(1, sentences.length);
  const sloppy = (text.match(/ [,.]|[!?]{2,}|\.\.(?!\.)|\bi\b/g) ?? []).length;

  let s = 0;
  if (sentences.length >= 5) {
    const u = Math.max(0, Math.min(1, (0.55 - cv) / 0.25));
    s += u * 1.3;
    if (u > 0.5) signals.push(`Very even sentence lengths (variation ${cv.toFixed(2)}); human writing usually varies more.`);
  }
  if (phraseRate > 0) {
    s += Math.min(phraseRate / 1.5, 1) * 1.6;
    if (phraseHits.length >= 2) signals.push(`Uses phrases typical of AI chatbots: “${phraseHits.slice(0, 4).join("”, “")}”.`);
  }
  if (openerFrac >= 0.2) { s += Math.min(openerFrac / 0.3, 1) * 0.8; signals.push(`${Math.round(openerFrac * 100)}% of sentences open with a formal connector (Moreover, Furthermore, In conclusion…).`); }
  if (formatting) { s += 0.7; signals.push("Contains chatbot-style formatting (bold markers, headings or long dashes)."); }
  if (longRatio > 0.1) { s += Math.min((longRatio - 0.08) / 0.1, 1) * 0.6; signals.push(`Unusually advanced vocabulary: ${Math.round(longRatio * 100)}% long words.`); }
  if (informal) { s -= Math.min(informal / 3, 1) * 1.5; signals.push(`Has informal spellings (${informal}), typical of a student typing.`); }
  if (lowerStarts > 0.2 || sloppy >= 3) { s -= 0.6; signals.push("Has small punctuation or capitalisation slips, typical of human writing."); }

  const style = styleOf(text);
  if (style && prior.length) {
    const ps = prior.reduce((a, p) => a + p.avgSentence, 0) / prior.length;
    const pw = prior.reduce((a, p) => a + p.avgWord, 0) / prior.length;
    const shift = Math.max(Math.abs(style.avgSentence - ps) / ps, Math.abs(style.avgWord - pw) / pw * 2.5);
    if (shift > 0.45) { s += 0.8; signals.push(`Writing style is very different from this student's earlier work (sentences ${Math.round(ps)} → ${Math.round(style.avgSentence)} words).`); }
  }
  let score = 1 / (1 + Math.exp(-(1.6 * s - 2.6)));
  // One stylistic feature on its own (e.g. a tidy writer with even sentences) is never enough to flag.
  const positives = signals.filter((x) => !/typical of (a student|human)/.test(x)).length;
  if (positives < 2) score = Math.min(score, 0.3);
  return { score, level: score >= 0.65 ? "high" : score >= 0.35 ? "medium" : "low", signals, words: n };
}

/** Heuristic, plus the language model's own judgement when one is connected. */
export async function aiLikelihood(text: string, ctx: { grade: string; prior: StyleProfile[] }): Promise<AiSignal> {
  const h = aiHeuristic(text, ctx.prior);
  if (h.score == null) return h;
  const llm = await chatJson<{ probability: number; reasons?: string[] }>(
    [
      {
        role: "system",
        content: `You assess whether a ${ctx.grade} student's assignment answer was likely produced by an AI chatbot (ChatGPT, Gemini…) rather than written by the student.
Consider: generic polished tone beyond the age level, absence of personal voice or local examples, formulaic structure, chatbot phrases.
Indian students often write in simple or imperfect English: that is NOT evidence of AI. Be cautious: false accusations harm students.
Return JSON {"probability": 0 to 1, "reasons": ["short reason", "…"]} with at most 3 reasons.`,
      },
      { role: "user", content: text.slice(0, 8000) },
    ],
    { temperature: 0, maxTokens: 300 },
  ).catch(() => null);
  if (!llm || typeof llm.probability !== "number") return h;
  const p = Math.max(0, Math.min(1, llm.probability));
  const score = 0.55 * p + 0.45 * h.score;
  const signals = [...h.signals, ...(llm.reasons ?? []).slice(0, 3).map((r) => `AI review: ${r}`)];
  return { score, level: score >= 0.65 ? "high" : score >= 0.35 ? "medium" : "low", signals };
}

/* ───────────────────────── integrity: copying between classmates ───────────────────────── */

function shingles(text: string, exclude: Set<string>) {
  const w = tokens(text);
  const out = new Set<string>();
  for (let i = 0; i + 5 <= w.length; i++) {
    const g = w.slice(i, i + 5).join(" ");
    if (!exclude.has(g)) out.add(g);
  }
  return out;
}

/**
 * Highest overlap between `text` and any other submission, ignoring wording that comes from
 * the assignment itself. Overlap = shared 5-word runs ÷ the shorter answer's runs.
 */
export function closestMatch(text: string, others: { id: string; content: string }[], assignmentText: string) {
  const ex = shingles(assignmentText, new Set());
  const mine = shingles(text, ex);
  let best: { id: string; overlap: number } | null = null;
  if (mine.size < 15) return best;
  for (const o of others) {
    const theirs = shingles(o.content, ex);
    if (theirs.size < 15) continue;
    let shared = 0;
    for (const g of mine) if (theirs.has(g)) shared++;
    const overlap = shared / Math.min(mine.size, theirs.size);
    if (!best || overlap > best.overlap) best = { id: o.id, overlap };
  }
  return best;
}
