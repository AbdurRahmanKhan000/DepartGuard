/**
 * FR-35: which reader the server uses. Set by the admin in the hosting settings, never on a screen:
 *   AI_PROVIDER  gemini (when not set), openai or anthropic
 *   AI_API_KEY   the key of that service
 *   AI_MODEL     optional; the model to use in place of the one named below
 * The key is not judged by how it starts. A provider name that is not one of the three gives no reader:
 * no other service is used in its place.
 */
import { anthropicReader, geminiReader, openaiReader } from "./adapters";
import { stubReader } from "./stub";
import { PROVIDERS, type PictureReader, type Provider } from "./types";

/** The developer's choice of a small, fast model for each service. Not tried against the real services. */
export const DEFAULT_MODELS: Record<Provider, string> = { gemini: "gemini-3.5-flash-lite", openai: "gpt-4o-mini", anthropic: "claude-haiku-4-5" };

export type ReaderConfig = { provider: string; model: string; keySet: boolean; reader: PictureReader | null; problem: string | null };
type Env = Record<string, string | undefined>;

export function readerFromEnv(env: Env = process.env, fetchImpl: typeof fetch = fetch): ReaderConfig {
  // Tests only: never on the hosting service, and only by the server's own setting.
  if (env.DEPARTGUARD_TEST_READER === "stub" && !env.VERCEL) { const r = stubReader(); return { provider: r.provider, model: r.model, keySet: false, reader: r, problem: null }; }
  const name = (env.AI_PROVIDER ?? "").trim().toLowerCase() || "gemini";
  const key = (env.AI_API_KEY ?? "").trim();
  if (!(PROVIDERS as readonly string[]).includes(name)) return { provider: name, model: "", keySet: key !== "", reader: null, problem: `AI_PROVIDER is set to "${name.slice(0, 40)}". It must be gemini, openai or anthropic.` };
  const provider = name as Provider;
  const model = (env.AI_MODEL ?? "").trim() || DEFAULT_MODELS[provider];
  if (!key) return { provider, model, keySet: false, reader: null, problem: "AI_API_KEY is not set, so pictures cannot be read." };
  const make = { gemini: geminiReader, openai: openaiReader, anthropic: anthropicReader }[provider];
  return { provider, model, keySet: true, reader: make(key, model, fetchImpl), problem: null };
}
