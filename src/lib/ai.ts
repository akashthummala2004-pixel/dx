import "server-only";

/**
 * LLM gateway. Providers (first configured wins):
 *   0. OpenRouter — OPENROUTER_API_KEY (+ OPENROUTER_MODEL, default google/gemini-3.8-flash). Same Gemini Flash
 *               model, reached through OpenRouter. Every request is pinned to providers that neither store nor
 *               train on data (data_collection "deny" + zero data retention), so no account setting is needed.
 *   1. Gemini — GEMINI_API_KEY (+ GEMINI_MODEL, default gemini-3.8-flash). One model for text AND images
 *               (tutor, quizzes, marking, Co-Pilot, handwriting / register / scanned-PDF reading). Recommended.
 *   2. Groq   — GROQ_API_KEY  (+ GROQ_MODEL / GROQ_VISION_MODEL)
 *   3. Ollama — OLLAMA_BASE_URL e.g. http://localhost:11434 (+ OLLAMA_MODEL / OLLAMA_VISION_MODEL)
 *   4. Offline — deterministic heuristics so the product still works with no keys.
 *
 * All online providers speak the OpenAI-compatible chat API. Use Gemini on a PAID (billing-enabled)
 * project: Google does not use paid-tier API data to improve its products. Student PII is redacted
 * before any call (see safety.ts).
 */

export type ChatMsg = { role: "system" | "user" | "assistant"; content: string };
type Provider = { name: "openrouter" | "gemini" | "groq" | "ollama"; model: string };

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const openrouterModel = () => process.env.OPENROUTER_MODEL || "google/gemini-3.8-flash";
const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const ollamaUrl = () => `${process.env.OLLAMA_BASE_URL!.replace(/\/$/, "")}/v1/chat/completions`;
const geminiModel = () => process.env.GEMINI_MODEL || "gemini-3.8-flash";

/** Human-readable label for the settings / sidebar. */
export const PROVIDER_LABEL = { openrouter: "Gemini Flash via OpenRouter", gemini: "Google Gemini", groq: "Groq", ollama: "Ollama (on-premise)", offline: "offline mode" } as const;

export function aiProvider(): { name: Provider["name"] | "offline"; model: string } {
  if (process.env.OPENROUTER_API_KEY) return { name: "openrouter", model: openrouterModel() };
  if (process.env.GEMINI_API_KEY) return { name: "gemini", model: geminiModel() };
  if (process.env.GROQ_API_KEY) return { name: "groq", model: process.env.GROQ_MODEL ?? "openai/gpt-oss-120b" };
  if (process.env.OLLAMA_BASE_URL) return { name: "ollama", model: process.env.OLLAMA_MODEL ?? "llama3.1" };
  return { name: "offline", model: "heuristic" };
}

function endpoint(p: Provider): { url: string; headers: Record<string, string> } {
  const json = { "content-type": "application/json" };
  if (p.name === "openrouter")
    return { url: OPENROUTER_URL, headers: { ...json, authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "x-title": "Mind Masters" } };
  if (p.name === "gemini") return { url: GEMINI_URL, headers: { ...json, authorization: `Bearer ${process.env.GEMINI_API_KEY}` } };
  if (p.name === "groq") return { url: GROQ_URL, headers: { ...json, authorization: `Bearer ${process.env.GROQ_API_KEY}` } };
  return { url: ollamaUrl(), headers: json };
}

async function complete(p: Provider, body: Record<string, unknown>, what: string) {
  const { url, headers } = endpoint(p);
  // Student data: on OpenRouter only route to endpoints that don't collect data and retain nothing.
  const privacy = p.name === "openrouter" ? { provider: { data_collection: "deny", zdr: true } } : {};
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify({ model: p.model, ...body, ...privacy }), signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new Error(`${what} (${PROVIDER_LABEL[p.name]}) returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string | null } }[] };
  return data.choices?.[0]?.message?.content ?? "";
}

export async function chat(messages: ChatMsg[], opts: { json?: boolean; temperature?: number; maxTokens?: number } = {}) {
  const p = aiProvider();
  if (p.name === "offline") return null;
  return complete(p as Provider, {
    messages,
    temperature: opts.temperature ?? 0.4,
    max_tokens: opts.maxTokens ?? 4096,
    ...(opts.json ? { response_format: { type: "json_object" } } : {}),
  }, "AI provider");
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
  return out ?? `${text}\n\n_(${LANGUAGES[lang]} translation needs an AI provider. Set GEMINI_API_KEY.)_`;
}

/** Vision model for scanned pages, handwriting and register photos. Gemini Flash reads images itself. */
export function visionProvider(): Provider | null {
  if (process.env.OPENROUTER_API_KEY) return { name: "openrouter", model: process.env.OPENROUTER_VISION_MODEL || openrouterModel() };
  if (process.env.GEMINI_API_KEY) return { name: "gemini", model: process.env.GEMINI_VISION_MODEL || geminiModel() };
  if (process.env.GROQ_API_KEY && process.env.GROQ_VISION_MODEL) return { name: "groq", model: process.env.GROQ_VISION_MODEL };
  if (process.env.OLLAMA_BASE_URL && process.env.OLLAMA_VISION_MODEL) return { name: "ollama", model: process.env.OLLAMA_VISION_MODEL };
  return null;
}

export async function describeImage(prompt: string, imageDataUrl: string): Promise<string | null> {
  const p = visionProvider();
  if (!p) return null;
  const out = await complete(p, {
    temperature: 0.1, max_tokens: 3000,
    messages: [{ role: "user", content: [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: imageDataUrl } }] }],
  }, "Vision model");
  return out || null;
}
