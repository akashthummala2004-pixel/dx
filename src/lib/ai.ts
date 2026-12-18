import "server-only";

/**
 * LLM gateway. Providers (first configured wins):
 *   1. Groq   — GROQ_API_KEY  (+ GROQ_MODEL, default llama-3.3-70b-versatile)
 *   2. Ollama — OLLAMA_BASE_URL e.g. http://localhost:11434 (+ OLLAMA_MODEL, default llama3.1)
 *   3. Offline — deterministic heuristics so the product still demos with no keys.
 *
 * Both online providers speak the OpenAI-compatible chat API. Groq does not train on API
 * inputs; Ollama keeps data on-premise. Student PII is redacted before any call (see safety.ts).
 */

export type ChatMsg = { role: "system" | "user" | "assistant"; content: string };

export function aiProvider(): { name: "groq" | "ollama" | "offline"; model: string } {
  if (process.env.GROQ_API_KEY) return { name: "groq", model: process.env.GROQ_MODEL ?? "llama-3.3-70b-versatile" };
  if (process.env.OLLAMA_BASE_URL) return { name: "ollama", model: process.env.OLLAMA_MODEL ?? "llama3.1" };
  return { name: "offline", model: "heuristic" };
}

export async function chat(messages: ChatMsg[], opts: { json?: boolean; temperature?: number; maxTokens?: number } = {}) {
  const p = aiProvider();
  if (p.name === "offline") return null;
  const url =
    p.name === "groq"
      ? "https://api.groq.com/openai/v1/chat/completions"
      : `${process.env.OLLAMA_BASE_URL!.replace(/\/$/, "")}/v1/chat/completions`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(p.name === "groq" ? { authorization: `Bearer ${process.env.GROQ_API_KEY}` } : {}),
    },
    body: JSON.stringify({
      model: p.model,
      messages,
      temperature: opts.temperature ?? 0.4,
      max_tokens: opts.maxTokens ?? 4096,
      ...(opts.json ? { response_format: { type: "json_object" } } : {}),
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw new Error(`AI provider ${p.name} returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { choices: { message: { content: string } }[] };
  return data.choices[0]?.message?.content ?? "";
}

export async function chatJson<T>(messages: ChatMsg[], opts: { temperature?: number; maxTokens?: number } = {}): Promise<T | null> {
  const out = await chat(messages, { ...opts, json: true });
  if (out == null) return null;
  const m = out.match(/\{[\s\S]*\}/);
  try {
    return JSON.parse(m ? m[0] : out) as T;
  } catch {
    throw new Error("The AI returned malformed JSON. Please try again.");
  }
}

export const LANGUAGES: Record<string, string> = {
  en: "English",
  te: "Telugu",
  hi: "Hindi",
  ta: "Tamil",
  kn: "Kannada",
  mr: "Marathi",
};

/** Translate text, preserving markdown and numbers. Offline: returns the source with a note. */
export async function translate(text: string, lang: string): Promise<string> {
  if (lang === "en" || !LANGUAGES[lang]) return text;
  const out = await chat(
    [
      {
        role: "system",
        content: `You are a professional translator for Indian schools. Translate the user's text into ${LANGUAGES[lang]} using simple words a parent in a Tier-2/3 town understands. Keep markdown formatting, names, numbers, dates and subject terms (add the English term in brackets for technical words). Output only the translation.`,
      },
      { role: "user", content: text },
    ],
    { temperature: 0.2 },
  );
  return out ?? `${text}\n\n_(${LANGUAGES[lang]} translation needs an AI provider. Set GROQ_API_KEY.)_`;
}

/** Vision model for scanned pages and diagrams (Groq Llama 4 Scout by default, or an Ollama vision model). */
export function visionProvider(): { name: "groq" | "ollama"; model: string } | null {
  if (process.env.GROQ_API_KEY) return { name: "groq", model: process.env.GROQ_VISION_MODEL ?? "meta-llama/llama-4-scout-17b-16e-instruct" };
  if (process.env.OLLAMA_BASE_URL && process.env.OLLAMA_VISION_MODEL) return { name: "ollama", model: process.env.OLLAMA_VISION_MODEL };
  return null;
}

export async function describeImage(prompt: string, imageDataUrl: string): Promise<string | null> {
  const p = visionProvider();
  if (!p) return null;
  const url = p.name === "groq" ? "https://api.groq.com/openai/v1/chat/completions" : `${process.env.OLLAMA_BASE_URL!.replace(/\/$/, "")}/v1/chat/completions`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(p.name === "groq" ? { authorization: `Bearer ${process.env.GROQ_API_KEY}` } : {}) },
    body: JSON.stringify({
      model: p.model, temperature: 0.1, max_tokens: 3000,
      messages: [{ role: "user", content: [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: imageDataUrl } }] }],
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw new Error(`Vision model returned ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { choices: { message: { content: string } }[] };
  return data.choices[0]?.message?.content ?? null;
}
