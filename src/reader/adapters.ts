/**
 * FR-35: the three adapters. Each one sends the picture (as base64) with the fixed instructions and gives
 * back the text of the answer. The key travels in a header only: never in the address, never in the body.
 * No adapter tries another model or another service when its own call fails.
 *
 * Honest note: these adapters were written from the public descriptions of the three services and tried
 * only against a stand-in for the network. None of them has been run against the real service.
 */
import { READER_PROMPT } from "./answer";
import { ReaderError, type PictureForReader, type PictureReader, type Provider } from "./types";

type Fetch = typeof fetch;
const NAMES: Record<Provider, string> = { gemini: "Google Gemini", openai: "OpenAI", anthropic: "Anthropic" };

/** The service's own error, in plain words, with the key taken out wherever it appears. */
async function failure(provider: Provider, model: string, res: Response, key: string): Promise<ReaderError> {
  let own = "";
  try {
    const body = await res.text();
    try { const j = JSON.parse(body) as { error?: { message?: unknown } | string }; own = typeof j.error === "string" ? j.error : String(j.error?.message ?? ""); } catch { own = ""; }
    if (!own) own = body.replace(/<[^>]*>/g, " ");
  } catch { own = ""; }
  own = hideKey(own.replace(/\s+/g, " ").trim(), key).slice(0, 300);
  const s = res.status;
  const cause =
    s === 404 ? `The model "${model}" is not available for this key. Set AI_MODEL to a model that the key can use.`
    : s === 401 || s === 403 ? "The service refused the key. Check AI_API_KEY in the hosting settings."
    : s === 400 ? "The service refused the request or the key."
    : s === 429 ? "The limit of the service for this key was reached. Try later, or raise the limit with the service."
    : s >= 500 ? "The service had a failure of its own."
    : "The service did not accept the request.";
  return new ReaderError(`${NAMES[provider]} answered with error ${s}. ${cause}${own ? ` The service said: "${own}"` : ""}`);
}

/** Takes the key (and any long part of it) out of a text before it is logged. */
export function hideKey(text: string, key: string): string {
  let out = text;
  if (key) {
    out = out.split(key).join("[key hidden]");
    for (let n = Math.min(key.length - 1, 24); n >= 8; n--) out = out.split(key.slice(0, n)).join("[key hidden]").split(key.slice(-n)).join("[key hidden]");
  }
  return out;
}

async function call(provider: Provider, model: string, key: string, fetchImpl: Fetch, url: string, headers: Record<string, string>, body: unknown, signal: AbortSignal): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchImpl(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new ReaderError(`${NAMES[provider]} could not be reached: ${hideKey(e instanceof Error ? e.message : String(e), key).slice(0, 300)}`);
  }
  if (!res.ok) throw await failure(provider, model, res, key);
  try { return await res.json(); } catch { throw new ReaderError(`${NAMES[provider]} gave an answer that could not be read as JSON.`); }
}

const KIND_WORDS = { advertisement: "an advertisement", chat_screenshot: "a screenshot of a chat or message", contract_photo: "a photo of a contract or letter" } as const;
const ask = (p: PictureForReader) => `${READER_PROMPT}\n\nThe person says this picture is ${KIND_WORDS[p.kind]}.`;

export function geminiReader(key: string, model: string, fetchImpl: Fetch): PictureReader {
  return {
    provider: "gemini", model,
    async read(p, signal) {
      const j = (await call("gemini", model, key, fetchImpl, `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { "x-goog-api-key": key }, {
        contents: [{ role: "user", parts: [{ text: ask(p) }, { inline_data: { mime_type: p.type, data: p.bytes.toString("base64") } }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0 },
      }, signal)) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      return (j.candidates?.[0]?.content?.parts ?? []).map((x) => x.text ?? "").join("");
    },
  };
}

export function openaiReader(key: string, model: string, fetchImpl: Fetch): PictureReader {
  return {
    provider: "openai", model,
    async read(p, signal) {
      const j = (await call("openai", model, key, fetchImpl, "https://api.openai.com/v1/chat/completions", { authorization: `Bearer ${key}` }, {
        model,
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: [{ type: "text", text: ask(p) }, { type: "image_url", image_url: { url: `data:${p.type};base64,${p.bytes.toString("base64")}` } }] }],
      }, signal)) as { choices?: { message?: { content?: string } }[] };
      return j.choices?.[0]?.message?.content ?? "";
    },
  };
}

export function anthropicReader(key: string, model: string, fetchImpl: Fetch): PictureReader {
  return {
    provider: "anthropic", model,
    async read(p, signal) {
      const j = (await call("anthropic", model, key, fetchImpl, "https://api.anthropic.com/v1/messages", { "x-api-key": key, "anthropic-version": "2023-06-01" }, {
        model, max_tokens: 2000,
        messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: p.type, data: p.bytes.toString("base64") } }, { type: "text", text: ask(p) }] }],
      }, signal)) as { content?: { type?: string; text?: string }[] };
      return (j.content ?? []).map((x) => x.text ?? "").join("");
    },
  };
}
