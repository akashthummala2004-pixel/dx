import "server-only";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

/**
 * Built-in NCERT question bank (classes 9–12), built by scripts/build_ncert.py from the
 * AIKosh "Gurukul" dataset. Loaded lazily once per server process (~18k questions).
 */
export interface NcertChapter { id: number; cls: number; subject: string; name: string; order: number }
export interface NcertQuestion { c: number; q: string; a: string; x: string; b: string; d: number; l: string }
interface Bank { source: string; chapters: NcertChapter[]; questions: NcertQuestion[]; byChapter: Map<number, NcertQuestion[]> }

const g = globalThis as unknown as { __ncert?: Bank | null };

export function ncertBank(): Bank | null {
  if (g.__ncert !== undefined) return g.__ncert;
  try {
    const raw = zlib.gunzipSync(fs.readFileSync(path.join(process.cwd(), "data", "ncert-gurukul.json.gz"))).toString("utf8");
    const data = JSON.parse(raw) as Omit<Bank, "byChapter">;
    const byChapter = new Map<number, NcertQuestion[]>();
    for (const q of data.questions) {
      const list = byChapter.get(q.c);
      if (list) list.push(q);
      else byChapter.set(q.c, [q]);
    }
    g.__ncert = { ...data, byChapter };
  } catch {
    g.__ncert = null; // bank not shipped with this deployment
  }
  return g.__ncert;
}

/** Maps a school subject ("Mathematics", grade "Class 9") to the NCERT book subjects it covers. */
export function ncertMatch(subjectName: string, grade: string): { cls: number; subjects: string[] } | null {
  const cls = Number(/\b(9|10|11|12)\b/.exec(grade)?.[1] ?? /\b(9|10|11|12)\b/.exec(subjectName)?.[1]);
  if (!cls) return null;
  const n = subjectName.toLowerCase();
  const subjects: string[] = [];
  if (/math/.test(n)) subjects.push("Maths");
  if (/physic/.test(n)) subjects.push("Physics");
  if (/chem/.test(n)) subjects.push("Chemistry");
  if (/bio|botany|zoology/.test(n)) subjects.push("Biology");
  if (/science|evs/.test(n) && !/social|computer|political/.test(n)) subjects.push(...(cls <= 10 ? ["Science"] : ["Physics", "Chemistry", "Biology"]));
  if (/social|history|geograph|civic|economic|political/.test(n)) subjects.push("Social Science");
  if (/english/.test(n)) subjects.push("English");
  if (/hindi|हिंदी/.test(n)) subjects.push("Hindi");
  // Classes 9–10 have one combined Science book; schools often split it into Physics/Chemistry/Biology.
  const books = cls <= 10 ? subjects.map((s) => (["Physics", "Chemistry", "Biology"].includes(s) ? "Science" : s)) : subjects;
  return books.length ? { cls, subjects: [...new Set(books)] } : null;
}

export function ncertChapters(cls: number, subjects: string[]) {
  const bank = ncertBank();
  if (!bank) return [];
  return bank.chapters
    .filter((c) => c.cls === cls && subjects.includes(c.subject))
    .map((c) => ({ ...c, count: bank.byChapter.get(c.id)?.length ?? 0 }))
    .sort((a, b) => a.subject.localeCompare(b.subject) || a.order - b.order || a.name.localeCompare(b.name));
}

export function ncertQuestions(chapterIds: number[]) {
  const bank = ncertBank();
  if (!bank) return [];
  return chapterIds.flatMap((id) => (bank.byChapter.get(id) ?? []).map((q) => ({ ...q, chapter: bank.chapters[id] })));
}

const STOP = new Set("the a an of and or to in is are was were be been what which who whom how why when where does do did for on with by as at from that this these those it its into than then there their they you your we our can will would should could about give explain describe define write name state find".split(" "));
const terms = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((w) => !STOP.has(w));

/**
 * Textbook passages most relevant to a student's message: a light BM25-style ranking over the
 * context paragraphs of the matching class and subject. Used to ground the AI tutor in NCERT text.
 */
export function ncertPassages(cls: number, subjects: string[], query: string, k = 3): { chapter: string; text: string }[] {
  const bank = ncertBank();
  const q = [...new Set(terms(query))];
  if (!bank || q.length === 0) return [];
  const chapterIds = new Set(bank.chapters.filter((c) => c.cls === cls && subjects.includes(c.subject)).map((c) => c.id));
  const docs: { c: number; text: string; t: string[] }[] = [];
  const seen = new Set<string>();
  for (const id of chapterIds)
    for (const item of bank.byChapter.get(id) ?? []) {
      const text = item.x || `${item.q} ${item.a}`;
      if (seen.has(text)) continue;
      seen.add(text);
      docs.push({ c: id, text, t: terms(`${item.q} ${text}`) });
    }
  if (!docs.length) return [];
  const df = new Map<string, number>();
  for (const d of docs) for (const w of new Set(d.t)) if (q.includes(w)) df.set(w, (df.get(w) ?? 0) + 1);
  const avg = docs.reduce((s, d) => s + d.t.length, 0) / docs.length;
  const scored = docs.map((d) => {
    let s = 0;
    for (const w of q) {
      const f = d.t.filter((x) => x === w).length;
      if (!f) continue;
      const idf = Math.log(1 + (docs.length - (df.get(w) ?? 0) + 0.5) / ((df.get(w) ?? 0) + 0.5));
      s += idf * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (d.t.length / avg))));
    }
    return { d, s };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  const best = scored[0]?.s ?? 0;
  return scored.filter((x) => x.s >= best * 0.5).slice(0, k).map((x) => ({ chapter: bank.chapters[x.d.c].name, text: x.d.text.slice(0, 700) }));
}
