/**
 * Routing engine behind the provider contract. Not server-only so `scripts/` (tsx) and tests can load it;
 * app code imports from "@/lib/ai/provider", which wraps this with `server-only`.
 */
import { createAnthropicAdapter, createAnthropicClient } from "./anthropic";
import {
  computeStatus,
  geminiKey,
  textModelFor,
  portraitAvailable,
  resolveImageProvider as resolveImage,
  resolveProvider as resolveText,
  unavailableImageMessage,
  unavailableTextMessage,
} from "./config";
import { createFashnAdapter } from "./fashn";
import { currentAiUser } from "./usage";
import type { Env } from "./config";
import { createGeminiAdapter, createGeminiClient } from "./gemini";
import { CACHE_TTL_MS, cacheEnabled, requestCacheKey, type AiCacheStore } from "./cache-policy";
import {
  AiUnavailableError,
  type AiStatus,
  type GenerateObjectOptions,
  type GenerateTextOptions,
  type ImageProvider,
  type PortraitOptions,
  type TextProvider,
  type TryOnOptions,
  type TryOnResult,
  type WebSearchOptions,
  type WebSearchResult,
} from "./types";

type TextAdapter = {
  generateObject<T>(o: GenerateObjectOptions<T>): Promise<T>;
  generateText(o: GenerateTextOptions): Promise<string>;
  /** Optional so test doubles for other tasks needn't implement it. Both real adapters do. */
  searchWeb?<T>(o: WebSearchOptions<T>): Promise<WebSearchResult<T>>;
};
type ImageAdapter = { generateTryOn(o: TryOnOptions): Promise<TryOnResult> };
type PortraitAdapter = { generatePortrait(o: PortraitOptions): Promise<TryOnResult> };

type Adapters = { anthropic?: TextAdapter; gemini?: TextAdapter & ImageAdapter & PortraitAdapter; fashn?: ImageAdapter };

// Clients are created lazily and keyed by the API key so a changed .env.local (dev reload) takes effect.
const cache = new Map<string, unknown>();
function memo<T>(key: string, make: () => T): T {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key) as T;
}

/**
 * Which keys serve the current call. The app wires a per-account resolver (./usage-store.ts → ./key-policy.ts): the
 * owner's server keys only for the owner, never on the public instance, and people's own saved keys. Scripts and tests
 * that never wire one keep reading process.env.
 */
type KeyEnvResolver = (userId: string | null) => Env;
let keyEnvResolver: KeyEnvResolver | null = null;
export function setAiKeyEnvResolver(fn: KeyEnvResolver | null): void {
  keyEnvResolver = fn;
}
/** The environment (keys + model settings) for the account this call is for. */
export function aiEnv(): Env {
  return keyEnvResolver ? keyEnvResolver(currentAiUser()) : process.env;
}

let overrides: Adapters | null = null;
/** Tests only: replace provider adapters (pass null to restore). */
export function setAiAdaptersForTesting(a: Adapters | null): void {
  overrides = a;
}

function textAdapterFor(p: TextProvider): TextAdapter {
  const o = overrides?.[p];
  if (o) return o;
  if (p === "anthropic") {
    const key = aiEnv().ANTHROPIC_API_KEY!.trim();
    return memo(`anthropic:${key}`, () => createAnthropicAdapter(createAnthropicClient(key)));
  }
  return geminiAdapter();
}

function geminiAdapter(): TextAdapter & ImageAdapter & PortraitAdapter {
  if (overrides?.gemini) return overrides.gemini;
  const key = geminiKey(aiEnv())!.trim();
  return memo(`gemini:${key}`, () => createGeminiAdapter(createGeminiClient(key)));
}

function imageAdapterFor(p: ImageProvider): ImageAdapter {
  if (p === "gemini") return geminiAdapter();
  if (overrides?.fashn) return overrides.fashn;
  const env = aiEnv();
  const key = env.FASHN_API_KEY!.trim();
  return memo(`fashn:${key}`, () => createFashnAdapter({ apiKey: key, env }));
}

export function aiStatus(prefs?: { text?: TextProvider | "auto" | null; image?: ImageProvider | "auto" | null }): AiStatus {
  return computeStatus(prefs, aiEnv());
}

export function resolveProvider(prefer?: TextProvider | "auto" | null): TextProvider | null {
  return resolveText(prefer, aiEnv());
}

export function resolveImageProvider(prefer?: ImageProvider | "auto" | null): ImageProvider | null {
  return resolveImage(prefer, aiEnv());
}

function textAdapter(prefer?: TextProvider | "auto"): TextAdapter {
  return textAdapterFor(textProvider(prefer));
}

function textProvider(prefer?: TextProvider | "auto"): TextProvider {
  const p = resolveText(prefer, aiEnv());
  if (!p) throw new AiUnavailableError(unavailableTextMessage());
  return p;
}

let cacheStore: AiCacheStore | null = null;
/** The app wires a persistent store (./usage-store.ts); tests may pass their own. null = no response cache. */
export function setAiCacheStore(store: AiCacheStore | null): void {
  cacheStore = store;
}

/** Identical in-flight requests share one call; finished ones come from the store within the task's TTL. */
const inflight = new Map<string, Promise<unknown>>();

async function cached<T>(
  kind: "object" | "text",
  o: GenerateTextOptions & { schema?: GenerateObjectOptions<T>["schema"] },
  run: () => Promise<T>,
  check: (v: unknown) => T | undefined,
): Promise<T> {
  const ttl = CACHE_TTL_MS[o.task];
  if (o.cache === false || !ttl || !cacheEnabled()) return run();
  const provider = textProvider(o.prefer);
  const key = requestCacheKey({ kind, provider, model: o.model ?? textModelFor(provider, o.task, aiEnv()), task: o.task, system: o.system, parts: o.parts, schema: o.schema, maxTokens: o.maxTokens });
  const now = Date.now();
  try {
    const hit = cacheStore?.get(key, now);
    if (hit !== undefined) {
      const v = check(hit);
      if (v !== undefined) return v;
    }
  } catch {
    /* a broken cache is a miss */
  }
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;
  const p = run().then((v) => {
    try {
      cacheStore?.set(key, o.task, v, now + ttl);
    } catch {
      /* best effort */
    }
    return v;
  });
  inflight.set(key, p);
  try {
    return await p;
  } finally {
    inflight.delete(key);
  }
}

export async function generateObject<T>(o: GenerateObjectOptions<T>): Promise<T> {
  return cached(
    "object",
    o,
    () => textAdapter(o.prefer).generateObject(o),
    (v) => {
      const r = o.schema.safeParse(v);
      return r.success ? r.data : undefined;
    },
  );
}

export async function generateText(o: GenerateTextOptions): Promise<string> {
  return cached("text", o, () => textAdapter(o.prefer).generateText(o), (v) => (typeof v === "string" && v ? v : undefined));
}

/** Domain-restricted web search with a JSON answer (Shop stores). Either key works. */
export async function searchWeb<T>(o: WebSearchOptions<T>): Promise<WebSearchResult<T>> {
  const adapter = textAdapter(o.prefer);
  if (!adapter.searchWeb) throw new AiUnavailableError("Web search isn't available for this AI provider.");
  return adapter.searchWeb(o);
}

export async function generateTryOn(o: TryOnOptions): Promise<TryOnResult> {
  const env = aiEnv();
  const p = resolveImage(o.prefer, env);
  if (!p) throw new AiUnavailableError(unavailableImageMessage(env));
  return imageAdapterFor(p).generateTryOn(o);
}

/** Portrait avatar render. Gemini only; no Gemini key → AiUnavailableError. */
export async function generatePortrait(o: PortraitOptions): Promise<TryOnResult> {
  if (!portraitAvailable(aiEnv())) throw new AiUnavailableError("The portrait needs a Gemini key. Add your own in Me → AI.");
  return geminiAdapter().generatePortrait(o);
}

/** Whether a Gemini key serves the current account (the portrait is Gemini only). */
export function portraitAvailableNow(): boolean {
  return portraitAvailable(aiEnv());
}
export { portraitAvailableNow as portraitAvailable };
