import type { z } from "zod";

/**
 * Provider-neutral AI types and errors. Deliberately NOT server-only so that scripts (tsx) and tests can
 * load the engine; app code should import from "@/lib/ai/provider" instead.
 */

export type AiTask =
  | "tagger" // clothing auto-tagging from photos (cheap, high volume)
  | "outfit-split" // find garments + boxes in an outfit photo
  | "stylist" // compose looks
  | "taste" // rewrite the taste profile
  | "critique" // mirror check
  | "calendar" // classify event occasions
  | "packing" // trip capsule
  | "gap" // wardrobe gap reasoning
  | "shop" // web search for products on the owner's stores
  | "match" // find the exact product a photographed piece is, on its brand's own site
  | "facing"; // portrait check: which way does the render face (yes/no style, cheapest model)

export type AiPart =
  | {
      type: "text";
      text: string;
      /** Optional prompt-cache breakpoint after this part (honoured by Anthropic; ignored elsewhere). */
      cache?: boolean;
    }
  | { type: "image"; mediaType: "image/png" | "image/jpeg" | "image/webp"; data: string /* base64, no data: prefix */ };

export type TextProvider = "anthropic" | "gemini";
export type ImageProvider = "gemini" | "fashn";

export type GenerateObjectOptions<T> = {
  task: AiTask;
  system: string;
  parts: AiPart[];
  schema: z.ZodType<T>;
  /** Short name for the schema (some providers want one). */
  schemaName?: string;
  maxTokens?: number;
  prefer?: TextProvider | "auto";
  /** Hint that `system` is stable and should be prompt-cached where supported. */
  cacheSystem?: boolean;
  /** Use this model instead of the task's default (the caller is responsible for picking one the provider has). */
  model?: string;
  /** Retries after the first attempt on 429 / 5xx / network errors (default 1). 0 = a one-call budget. */
  retries?: number;
  /**
   * Response cache (src/lib/ai/cache-policy.ts): identical requests within the task's TTL return the stored answer
   * without a call. `false` skips it for this call.
   */
  cache?: boolean;
};

export type GenerateTextOptions = Omit<GenerateObjectOptions<never>, "schema" | "schemaName">;

export type TryOnOptions = {
  /** The person photo (front-facing, full body ideally). */
  person: AiPart & { type: "image" };
  /** Garment images (cutouts preferred), in wearing order: base layers first. */
  garments: { image: AiPart & { type: "image" }; description: string; categoryGroup: string }[];
  prefer?: ImageProvider | "auto";
  /** Gemini only (FASHN ignores it). Default "1K". */
  imageSize?: ImageSize;
};

export type TryOnResult = { data: Buffer; mediaType: string; provider: string };

/**
 * Portrait avatar render (Gemini only). `parts` is the full, ordered prompt: text instructions and the
 * reference images they refer to by number. Built by src/lib/portrait/core.ts.
 */
export type PortraitOptions = {
  parts: AiPart[];
  /** Output shape (default 3:4). Best shape keeps the photo's own framing. */
  aspectRatio?: "3:4" | "2:3" | "9:16" | "4:5" | "1:1";
  imageSize?: ImageSize;
  /** Image model for this render (defaults to GEMINI_PORTRAIT_MODEL). Part of the portrait cache key. */
  model?: string;
  /** What the render is, for the usage meter: "portrait" (default), "portrait-sharpen" or "cleanup" (wardrobe photo clean-up). */
  task?: "portrait" | "portrait-sharpen" | "cleanup";
};

/** Gemini image output size. Try-on stays at 1K; the zoomable portrait asks for 2K. */
export type ImageSize = "1K" | "2K" | "4K";

/**
 * Web search restricted to a few domains (Shop "stores"). The model searches, then answers with JSON matching
 * `schema`. Providers: Anthropic's server-side web search tool (`allowed_domains`) or Gemini's Google Search
 * grounding (domain restriction by instruction; results are filtered by domain afterwards either way).
 * Prompts must carry garment attributes, sizes and price ranges only: never the owner's name or photos.
 */
export type WebSearchOptions<T> = {
  task: "shop" | "match";
  system: string;
  prompt: string;
  /** Hosts the search may use, e.g. ["myntra.com"]. */
  domains: string[];
  /** Upper bound on searches the model may run in this one call. */
  maxSearches: number;
  schema: z.ZodType<T>;
  maxTokens?: number;
  prefer?: TextProvider | "auto";
};

/** A page the search engine returned (Anthropic result blocks, or resolved Gemini grounding chunks). */
export type WebSource = { url: string; title: string };

export type WebSearchResult<T> = {
  /** The model's JSON answer, or null when it couldn't be read (sources may still be useful). */
  data: T | null;
  sources: WebSource[];
  provider: TextProvider;
  /** Searches the provider reports it ran (for cost caps). */
  searches: number;
};

export type AiStatus = {
  text: TextProvider | null; // provider that would serve text/vision right now
  image: ImageProvider | null; // provider that would serve try-on right now
  configured: { anthropic: boolean; gemini: boolean; fashn: boolean };
};

export class AiUnavailableError extends Error {
  constructor(message = "No AI key is set for your account. Add a Gemini or Anthropic key in Me → AI. Either one works on its own.") {
    super(message);
    this.name = "AiUnavailableError";
  }
}

export type AiResponseReason = "refusal" | "truncated" | "invalid" | "empty";

/** The model refused, returned nothing parseable, or the response failed schema validation. */
export class AiResponseError extends Error {
  constructor(
    message: string,
    readonly provider: string,
    readonly reason: AiResponseReason = "invalid",
  ) {
    super(message);
    this.name = "AiResponseError";
  }
}

export type AiRequestErrorKind = "auth" | "billing" | "rate_limit" | "bad_request" | "timeout" | "server" | "network" | "unknown";

/** The provider call itself failed (HTTP error, timeout, network). Never carries keys or payloads. */
export class AiRequestError extends Error {
  constructor(
    message: string,
    readonly provider: string,
    readonly kind: AiRequestErrorKind,
    readonly status?: number,
  ) {
    super(message);
    this.name = "AiRequestError";
  }
  get retryable(): boolean {
    // Timeouts are not retried: a second full-length wait would stall the caller past its fallback.
    return this.kind === "rate_limit" || this.kind === "server" || this.kind === "network";
  }
}
