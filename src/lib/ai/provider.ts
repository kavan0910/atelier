import "server-only";

/**
 * Provider-neutral AI interface. EVERY AI call in Atelier goes through these functions so either an
 * Anthropic key or a Gemini key (or both) works. Implementations live in ./anthropic.ts, ./gemini.ts and
 * ./fashn.ts; routing lives in ./engine.ts (re-exported via ./router.ts).
 *
 * Provider selection (see resolveProvider):
 *   1. explicit `prefer` argument (e.g. from profiles.settings.aiProvider), if that provider is configured
 *   2. env AI_PROVIDER = "anthropic" | "gemini" (default "auto"); try-on also honours TRYON_PROVIDER
 *   3. auto: whichever key is set; if both, Anthropic for text/vision, Gemini for images
 * Image generation (try-on) is Gemini or FASHN only — Anthropic has no image output.
 *
 * Types and error classes live in ./types.ts (not server-only, so scripts/tests can use them).
 */
export * from "./types";

// ---- The functions below are the contract. ----
export { generateObject, generateText, searchWeb, generateTryOn, generatePortrait, portraitAvailable, aiStatus, resolveProvider, resolveImageProvider, withAiUser } from "./router";
