/**
 * Pure configuration: which keys exist, which provider serves a request, which model per task.
 * Every function takes `env` so tests can drive the selection matrix without touching process.env.
 */
import type { AiStatus, AiTask, ImageProvider, TextProvider } from "./types";

export type Env = Record<string, string | undefined>;

const has = (v: string | undefined) => typeof v === "string" && v.trim().length > 0;

export function configuredProviders(env: Env = process.env): AiStatus["configured"] {
  return {
    anthropic: has(env.ANTHROPIC_API_KEY),
    gemini: has(env.GEMINI_API_KEY) || has(env.GOOGLE_API_KEY),
    fashn: has(env.FASHN_API_KEY),
  };
}

export function geminiKey(env: Env = process.env): string | undefined {
  return has(env.GEMINI_API_KEY) ? env.GEMINI_API_KEY : has(env.GOOGLE_API_KEY) ? env.GOOGLE_API_KEY : undefined;
}

function envChoice<T extends string>(value: string | undefined, allowed: readonly T[]): T | null {
  const v = value?.trim().toLowerCase();
  return v && (allowed as readonly string[]).includes(v) ? (v as T) : null;
}

/** Text/vision provider: prefer (if configured) → AI_PROVIDER (if configured) → Anthropic → Gemini → null. */
export function resolveProvider(prefer?: TextProvider | "auto" | null, env: Env = process.env): TextProvider | null {
  const c = configuredProviders(env);
  if (prefer && prefer !== "auto" && c[prefer]) return prefer;
  const fromEnv = envChoice(env.AI_PROVIDER, ["anthropic", "gemini"] as const);
  if (fromEnv && c[fromEnv]) return fromEnv;
  if (c.anthropic) return "anthropic";
  if (c.gemini) return "gemini";
  return null;
}

/** Try-on provider: prefer → TRYON_PROVIDER → AI_PROVIDER=gemini → Gemini → FASHN → null. */
export function resolveImageProvider(prefer?: ImageProvider | "auto" | null, env: Env = process.env): ImageProvider | null {
  const c = configuredProviders(env);
  if (prefer && prefer !== "auto" && c[prefer]) return prefer;
  const fromEnv = envChoice(env.TRYON_PROVIDER, ["gemini", "fashn"] as const) ?? envChoice(env.AI_PROVIDER, ["gemini"] as const);
  if (fromEnv && c[fromEnv]) return fromEnv;
  if (c.gemini) return "gemini";
  if (c.fashn) return "fashn";
  return null;
}

export function computeStatus(
  prefs: { text?: TextProvider | "auto" | null; image?: ImageProvider | "auto" | null } = {},
  env: Env = process.env,
): AiStatus {
  return { text: resolveProvider(prefs.text, env), image: resolveImageProvider(prefs.image, env), configured: configuredProviders(env) };
}

export function unavailableTextMessage(): string {
  return "No AI key is set for your account. Add a Gemini or Anthropic key in Me → AI. Either one works on its own.";
}

export function unavailableImageMessage(env: Env = process.env): string {
  return configuredProviders(env).anthropic
    ? "Try-on needs a Gemini or FASHN key, because Claude can't generate images. Add one in Me → AI."
    : "Try-on needs a Gemini or FASHN key. Add one in Me → AI.";
}

// ---- Models ----

/**
 * Cheap, high-volume or yes/no tasks: tagging, outfit split, the portrait facing check and calendar occasion
 * classification. They go to the cheapest model (Gemini flash-lite, Claude Haiku). Everything else is a reasoning
 * task and stays on the stronger model (stylist, critique, packing, taste, gap copy, store search).
 */
const CHEAP_TASKS = new Set<AiTask>(["tagger", "outfit-split", "facing", "calendar"]);
export const isCheapTask = (task: AiTask) => CHEAP_TASKS.has(task);

export const DEFAULT_MODELS = {
  anthropic: { reasoning: "claude-sonnet-5-5", fast: "claude-haiku-5-5" },
  // Defaults use models badged "Stable" on aistudio.google.com/docs/models (checked 2026-11-29).
  // `cheap` serves the CHEAP_TASKS (GEMINI_CHEAP_MODEL). `fast` (GEMINI_FAST_MODEL) is no longer used by default.
  gemini: {
    reasoning: "gemini-3.8-flash",
    fast: "gemini-3.6-flash",
    cheap: "gemini-3.1-flash-lite",
    image: "gemini-3.1-flash-image",
    /** Economy portrait angles other than the front (GEMINI_PORTRAIT_ANGLE_MODEL). */
    angle: "gemini-3.1-flash-lite-image",
  },
} as const;

const pick = (v: string | undefined, fallback: string) => (has(v) ? v!.trim() : fallback);

export function anthropicModel(task: AiTask, env: Env = process.env): string {
  return isCheapTask(task)
    ? pick(env.ANTHROPIC_TAGGER_MODEL, DEFAULT_MODELS.anthropic.fast)
    : pick(env.ANTHROPIC_STYLIST_MODEL, DEFAULT_MODELS.anthropic.reasoning);
}

/** The cheapest Gemini text/vision model (GEMINI_CHEAP_MODEL). */
export function geminiCheapModel(env: Env = process.env): string {
  return pick(env.GEMINI_CHEAP_MODEL, DEFAULT_MODELS.gemini.cheap);
}

export function geminiModel(task: AiTask, env: Env = process.env): string {
  return isCheapTask(task) ? geminiCheapModel(env) : pick(env.GEMINI_TEXT_MODEL, DEFAULT_MODELS.gemini.reasoning);
}

/** Model a text task would use on a provider (for cache keys and the usage meter). */
export function textModelFor(provider: "anthropic" | "gemini", task: AiTask, env: Env = process.env): string {
  return provider === "anthropic" ? anthropicModel(task, env) : geminiModel(task, env);
}

export function geminiImageModel(env: Env = process.env): string {
  return pick(env.GEMINI_IMAGE_MODEL, DEFAULT_MODELS.gemini.image);
}

/** Model for the photo-real portrait avatar's front (the canon). Defaults to the configured image model. */
export function geminiPortraitModel(env: Env = process.env): string {
  return pick(env.GEMINI_PORTRAIT_MODEL, geminiImageModel(env));
}

/** Model for the other portrait angles in Economy (GEMINI_PORTRAIT_ANGLE_MODEL). Best uses the portrait model. */
export function geminiPortraitAngleModel(env: Env = process.env): string {
  return pick(env.GEMINI_PORTRAIT_ANGLE_MODEL, DEFAULT_MODELS.gemini.angle);
}

/** The portrait avatar is Gemini only (FASHN can't change the camera angle). */
export function portraitAvailable(env: Env = process.env): boolean {
  return configuredProviders(env).gemini;
}

export type Effort = "low" | "medium" | "high";

/** Reasoning effort per task (Anthropic `output_config.effort`, Gemini `thinkingLevel`). */
export const TASK_EFFORT: Record<AiTask, Effort> = {
  tagger: "low",
  "outfit-split": "medium",
  stylist: "medium",
  taste: "low",
  critique: "medium",
  calendar: "low",
  packing: "medium",
  gap: "medium",
  shop: "low",
  match: "medium",
  facing: "low",
};

/** Per-request timeout. Vision/structured calls are slower than plain text. */
export const TASK_TIMEOUT_MS: Record<AiTask, number> = {
  tagger: 60_000,
  "outfit-split": 90_000,
  stylist: 90_000,
  taste: 60_000,
  critique: 90_000,
  calendar: 45_000,
  packing: 90_000,
  gap: 90_000,
  shop: 120_000,
  match: 120_000,
  facing: 30_000,
};

export const TRYON_TIMEOUT_MS = 150_000;
export const PORTRAIT_TIMEOUT_MS = 150_000;
