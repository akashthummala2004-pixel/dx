import "server-only";
import { describeImage, visionProvider } from "./ai";

const MAX_VISION_PAGES = 20;
const PROMPT = `This is one page of an Indian school/college textbook, worksheet or notes.
1. Transcribe ALL text exactly, keeping headings, numbering, equations (plain text like x^2, √, π) and tables (as markdown).
2. For every diagram, figure, graph or labelled illustration, add a line "[Figure: …]" describing what it shows, its labels and any values, so questions can be written about it.
Output only the transcription.`;

export interface PdfResult { text: string; pages: number; visionPages: number; note?: string }

/**
 * Extracts text from a PDF. Pages with little or no selectable text (scans, photos of
 * worksheets) and, when `diagrams` is set, every page, are read by the vision model.
 */
export async function extractPdf(buf: Uint8Array, opts: { diagrams?: boolean; prompt?: string } = {}): Promise<PdfResult> {
  const prompt = opts.prompt ?? PROMPT;
  const { extractText, getDocumentProxy, renderPageAsImage } = await import("unpdf");
  const pdf = await getDocumentProxy(buf.slice());
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  const pages = (Array.isArray(text) ? text : [text]).map((t) => t.trim());
  const needVision = pages.map((t, i) => (opts.diagrams || t.replace(/\s/g, "").length < 80) && i < MAX_VISION_PAGES);
  const want = needVision.filter(Boolean).length;
  if (!want) return { text: pages.join("\n\n"), pages: totalPages, visionPages: 0 };

  if (!visionProvider()) {
    const joined = pages.join("\n\n");
    return {
      text: joined, pages: totalPages, visionPages: 0,
      note: joined.length < 200 ? "This looks like a scanned PDF. Connect an AI provider (GEMINI_API_KEY) to read scanned pages automatically." : undefined,
    };
  }
  const out = [...pages];
  let done = 0;
  const idx = needVision.map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
  // three pages at a time keeps latency reasonable without hitting rate limits
  for (let k = 0; k < idx.length; k += 3) {
    await Promise.all(idx.slice(k, k + 3).map(async (i) => {
      const img = await renderPageAsImage(pdf, i + 1, { canvasImport: () => import("@napi-rs/canvas"), scale: 1.6, format: "jpeg", quality: 0.85, toDataURL: true });
      const read = await describeImage(prompt, img).catch(() => null);
      if (read?.trim()) { out[i] = read.trim(); done++; }
    }));
  }
  return {
    text: out.join("\n\n"), pages: totalPages, visionPages: done,
    note: totalPages > MAX_VISION_PAGES && want >= MAX_VISION_PAGES ? `Only the first ${MAX_VISION_PAGES} pages were read with AI vision; upload long books chapter by chapter.` : undefined,
  };
}
