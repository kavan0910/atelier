/**
 * Price table for the usage meter's cost estimate. ONE place to change prices. Values are approximate list
 * prices in USD (third-party figures, checked 2026-11-30); the meter labels every number as an estimate.
 *
 * Token prices are USD per 1M tokens. `perImage` (by output size) and `perCall` are only used when a response
 * carried no usage report. Override any model (or add one) without a code change:
 *   ATELIER_AI_PRICES='{"gemini-3.1-flash-image":{"outImage":60},"my-model":{"in":1,"out":4}}'
 */
import type { AiUsageEvent } from "./usage";

export type ModelPrice = {
  /** Prompt tokens (text). */
  in: number;
  /** Prompt tokens (images); defaults to `in`. */
  inImage?: number;
  /** Output text and thinking tokens. */
  out: number;
  /** Output image tokens. */
  outImage?: number;
  /** Anthropic prompt-cache read / write, per 1M tokens. */
  cacheRead?: number;
  cacheWrite?: number;
  /** Fallback when no usage was reported: per generated image, by size. */
  perImage?: Partial<Record<"1K" | "2K" | "4K", number>>;
  /** Fallback when no usage was reported: per text call. */
  perCall?: number;
  /** Per web search (grounding / server tool). */
  perSearch?: number;
};

export const DEFAULT_PRICES: Record<string, ModelPrice> = {
  // Gemini image models. At 1K an image is about 1,120 output tokens; flash-lite-image bills 1,120 prompt
  // tokens per INPUT image (flash-image about 258), so fewer reference images matter most there.
  "gemini-3.1-flash-image": { in: 0.5, out: 3, outImage: 60, perImage: { "1K": 0.067, "2K": 0.1, "4K": 0.15 } },
  "gemini-3.1-flash-lite-image": { in: 0.25, out: 1.5, outImage: 30, perImage: { "1K": 0.034, "2K": 0.05, "4K": 0.075 } },
  "gemini-3-pro-image": { in: 2, out: 12, outImage: 120, perImage: { "1K": 0.134, "2K": 0.134, "4K": 0.24 } },
  // Gemini text models.
  "gemini-3.8-flash": { in: 0.5, out: 3, perCall: 0.004, perSearch: 0.014 },
  "gemini-3.6-flash": { in: 0.3, out: 2.5, perCall: 0.003, perSearch: 0.014 },
  "gemini-3.5-flash-lite": { in: 0.1, out: 0.4, perCall: 0.0005 },
  "gemini-3.1-flash-lite": { in: 0.1, out: 0.4, perCall: 0.0005 },
  // Anthropic.
  "claude-sonnet-5-5": { in: 3, out: 15, cacheRead: 0.3, cacheWrite: 3.75, perCall: 0.02, perSearch: 0.01 },
  "claude-haiku-5-5": { in: 1, out: 5, cacheRead: 0.1, cacheWrite: 1.25, perCall: 0.004 },
  // FASHN try-on (per image only).
  fashn: { in: 0, out: 0, perImage: { "1K": 0.075, "2K": 0.075, "4K": 0.075 } },
};

/** Used for a model missing from the table. */
const FALLBACK: Record<AiUsageEvent["kind"], ModelPrice> = {
  text: { in: 0.5, out: 3, perCall: 0.005, perSearch: 0.014 },
  search: { in: 0.5, out: 3, perCall: 0.005, perSearch: 0.014 },
  image: { in: 0.5, out: 3, outImage: 60, perImage: { "1K": 0.067, "2K": 0.1, "4K": 0.15 } },
};

let parsedFor: string | undefined;
let parsed: Record<string, Partial<ModelPrice>> = {};

/** The table with ATELIER_AI_PRICES merged in (bad JSON is ignored). */
export function priceTable(env: Record<string, string | undefined> = process.env): Record<string, ModelPrice> {
  const raw = env.ATELIER_AI_PRICES?.trim() ?? "";
  if (raw !== parsedFor) {
    parsedFor = raw;
    try {
      const v = raw ? JSON.parse(raw) : {};
      parsed = v && typeof v === "object" && !Array.isArray(v) ? v : {};
    } catch {
      parsed = {};
    }
  }
  const out: Record<string, ModelPrice> = { ...DEFAULT_PRICES };
  for (const [model, p] of Object.entries(parsed)) {
    if (!p || typeof p !== "object") continue;
    out[model] = { ...(out[model] ?? { in: 0, out: 0 }), ...p } as ModelPrice;
  }
  return out;
}

export function priceFor(model: string, kind: AiUsageEvent["kind"], env?: Record<string, string | undefined>): ModelPrice {
  return priceTable(env)[model] ?? FALLBACK[kind];
}

/** Estimated USD for one call. Failed calls cost nothing. */
export function estimateCost(
  e: Pick<AiUsageEvent, "model" | "kind" | "ok" | "tokens" | "imageSize" | "searches" | "images">,
  env?: Record<string, string | undefined>,
): number {
  if (!e.ok) return 0;
  const p = priceFor(e.model, e.kind, env);
  const M = 1_000_000;
  let usd = (e.searches ?? 0) * (p.perSearch ?? 0);
  const t = e.tokens;
  if (t) {
    const cacheRead = t.cacheRead * (p.cacheRead ?? p.in);
    const cacheWrite = t.cacheWrite * (p.cacheWrite ?? p.in);
    usd +=
      (t.inputText * p.in + t.inputImage * (p.inImage ?? p.in) + cacheRead + cacheWrite + (t.outputText + t.thoughts) * p.out + t.outputImage * (p.outImage ?? p.out)) / M;
    return usd;
  }
  if (e.kind === "image") {
    const size = (e.imageSize === "2K" || e.imageSize === "4K" ? e.imageSize : "1K") as "1K" | "2K" | "4K";
    usd += (e.images ?? 1) * (p.perImage?.[size] ?? p.perImage?.["1K"] ?? FALLBACK.image.perImage!["1K"]!);
  } else usd += p.perCall ?? 0;
  return usd;
}
