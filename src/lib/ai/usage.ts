/**
 * AI usage events: every provider call (ok or failed) reports one event here; the app wires a sink that stores it
 * in `ai_usage` (./usage-store.ts) for the Me usage meter. Not server-only so the adapters, scripts and tests can
 * load it; with no sink set, events go nowhere.
 *
 * Token counts come from the provider's own usage report (Gemini `usageMetadata`, Anthropic `usage`). When a
 * response carries none, the cost estimate falls back to a per-image or per-call price (./pricing.ts).
 */
import { AsyncLocalStorage } from "node:async_hooks";

export type AiUsageKind = "text" | "image" | "search";

export type AiTokenCounts = {
  /** Prompt tokens by modality (text includes cached reads; images are the reference photos). */
  inputText: number;
  inputImage: number;
  /** Anthropic prompt-cache reads/writes (subsets priced differently); 0 elsewhere. */
  cacheRead: number;
  cacheWrite: number;
  /** Output tokens by modality; thinking tokens are billed like text output. */
  outputText: number;
  outputImage: number;
  thoughts: number;
};

export type AiUsageEvent = {
  provider: string;
  /** AiTask, or "tryon" / "portrait" / "portrait-sharpen". */
  task: string;
  model: string;
  kind: AiUsageKind;
  imageSize?: string | null;
  ok: boolean;
  /** null when the provider reported no usage (cost then falls back to the per-call estimate). */
  tokens: AiTokenCounts | null;
  /** Web searches run (search calls). */
  searches?: number;
  /** Output images (image calls). */
  images?: number;
  /** Which user the call was for, when known (see withAiUser). */
  userId?: string | null;
  at: number;
};

type Sink = (e: AiUsageEvent) => void;
let sink: Sink | null = null;

/** The app (or a test) decides where events go. Pass null to stop recording. */
export function setAiUsageSink(fn: Sink | null): void {
  sink = fn;
}

const als = new AsyncLocalStorage<{ userId: string }>();

/** Attribute every AI call made inside `fn` to this user (route handlers and per-user jobs). */
export function withAiUser<T>(userId: string, fn: () => T): T {
  return als.run({ userId }, fn);
}

export function currentAiUser(): string | null {
  return als.getStore()?.userId ?? null;
}

/** Report one call. Never throws: a broken meter must not break an AI feature. */
export function emitAiUsage(e: Omit<AiUsageEvent, "at" | "userId"> & { at?: number; userId?: string | null }): void {
  if (!sink) return;
  try {
    sink({ ...e, at: e.at ?? Date.now(), userId: e.userId ?? currentAiUser() });
  } catch {
    /* metering is best effort */
  }
}

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

type ModalityCount = { modality?: string; tokenCount?: number };
/** The slice of Gemini's `usageMetadata` we read. */
export type GeminiUsageMetadata = {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  cachedContentTokenCount?: number;
  promptTokensDetails?: ModalityCount[];
  candidatesTokensDetails?: ModalityCount[];
};

const byModality = (list: ModalityCount[] | undefined, m: string) => (list ?? []).filter((d) => String(d.modality).toUpperCase() === m).reduce((s, d) => s + n(d.tokenCount), 0);

/**
 * Gemini usage → token counts. Prompt and output are split by modality when the details are present. Without
 * output details, an image call's output is counted as image tokens (a slight overestimate) and a text call's as text.
 */
export function geminiTokens(u: GeminiUsageMetadata | undefined | null, kind: AiUsageKind): AiTokenCounts | null {
  if (!u || (u.promptTokenCount == null && u.candidatesTokenCount == null)) return null;
  const prompt = n(u.promptTokenCount);
  const inputImage = u.promptTokensDetails?.length ? byModality(u.promptTokensDetails, "IMAGE") : 0;
  const out = n(u.candidatesTokenCount);
  let outputImage = 0;
  let outputText = out;
  if (u.candidatesTokensDetails?.length) {
    outputImage = byModality(u.candidatesTokensDetails, "IMAGE");
    outputText = Math.max(0, out - outputImage);
  } else if (kind === "image") {
    outputImage = out;
    outputText = 0;
  }
  return { inputText: Math.max(0, prompt - inputImage), inputImage, cacheRead: 0, cacheWrite: 0, outputText, outputImage, thoughts: n(u.thoughtsTokenCount) };
}

/** The slice of Anthropic's `usage` we read. */
export type AnthropicUsage = {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
};

export function anthropicTokens(u: AnthropicUsage | undefined | null): AiTokenCounts | null {
  if (!u) return null;
  return {
    inputText: n(u.input_tokens),
    inputImage: 0,
    cacheRead: n(u.cache_read_input_tokens),
    cacheWrite: n(u.cache_creation_input_tokens),
    outputText: n(u.output_tokens),
    outputImage: 0,
    thoughts: 0,
  };
}

/** Sum token counts (multi-turn calls). null + x = x. */
export function addTokens(a: AiTokenCounts | null, b: AiTokenCounts | null): AiTokenCounts | null {
  if (!a) return b;
  if (!b) return a;
  return {
    inputText: a.inputText + b.inputText,
    inputImage: a.inputImage + b.inputImage,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite: a.cacheWrite + b.cacheWrite,
    outputText: a.outputText + b.outputText,
    outputImage: a.outputImage + b.outputImage,
    thoughts: a.thoughts + b.thoughts,
  };
}
