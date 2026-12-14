import "server-only";
/**
 * Gap analysis bound to the app DB (pure engine in ./gaps-core.ts).
 *
 *   wishlistUnlocks(userId)        // Map<itemId, Unlock>  → "unlocks N new looks" badges
 *   await gapSuggestions(userId)   // missing staples ranked by looks × relevance (AI-phrased when available)
 *   await topGap(userId)           // the single best suggestion for Today / Shop, or null
 */
import { z } from "zod";
import { getProfile } from "@/lib/auth/profile";
import { listItems, type Item } from "@/lib/wardrobe/queries";
import { aiStatus, generateObject } from "@/lib/ai/provider";
import { OUTPUT_COPY_RULE, plainCopy } from "@/lib/copy";
import type { MoneySettings } from "./budget-core";
import { getIndianWear } from "@/lib/wardrobe/indian-wear-server";
import { archetypeGaps, unlocksForMany, type Climate, type Frame, type GapSuggestion, type Unlock } from "./gaps-core";

export * from "./gaps-core";

/** Rough climate from the home city's latitude, else from which currencies they budget in (default: Toronto-like). */
export function climateFor(settings: MoneySettings): Climate {
  const lat = settings.homeCity?.lat;
  if (typeof lat === "number") {
    const a = Math.abs(lat);
    return { cold: a >= 38, rainy: a < 32 || a >= 45, hot: a < 30 };
  }
  const b = settings.budgets ?? {};
  const inrOnly = b.INR != null && b.CAD == null;
  return inrOnly ? { cold: false, rainy: true, hot: true } : { cold: true, rainy: true, hot: false };
}

function ownedAndWishlist(userId: string): { owned: Item[]; wishlist: Item[] } {
  const rows = listItems(userId, { status: ["owned", "wishlist"] });
  return { owned: rows.filter((r) => r.status === "owned"), wishlist: rows.filter((r) => r.status === "wishlist") };
}

/** New looks each wishlist item would unlock if bought. */
export function wishlistUnlocks(userId: string, data = ownedAndWishlist(userId)): Map<string, Unlock> {
  return unlocksForMany(data.owned, data.wishlist.slice(0, 80), { indianWear: getIndianWear(userId).on });
}

const PhrasingSchema = z.object({
  suggestions: z.array(z.object({ key: z.string(), headline: z.string().max(80), why: z.string().max(200) })).max(8),
});

type Phrased = GapSuggestion & { headline: string; why: string };
const g = globalThis as unknown as { __atelierGapCache?: Map<string, { at: number; sig: string; value: Phrased[] }> };
const CACHE_MS = 6 * 60 * 60 * 1000;
/** The Shop page awaits this; never let copywriting hold it hostage. */
const AI_TIMEOUT_MS = 5000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("AI phrasing timed out")), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

/**
 * Missing staples, best first. Deterministic headline/why; when an AI provider is configured the copy is
 * rephrased once per wardrobe change (cached 6h in-process). Never throws because of AI.
 */
export async function gapSuggestions(userId: string, opts: { limit?: number; ai?: boolean; owned?: Item[] } = {}): Promise<Phrased[]> {
  const profile = getProfile(userId);
  const settings = (profile.settings ?? {}) as MoneySettings;
  const owned = opts.owned ?? ownedAndWishlist(userId).owned;
  const frame = (profile.bodyFrame ?? "neutral") as Frame;
  const indianWear = getIndianWear(userId).on;
  const base = archetypeGaps(owned, { climate: climateFor(settings), frame, limit: opts.limit ?? 5, indianWear });
  const fallback: Phrased[] = base.map((s) => ({ ...s, headline: s.label, why: s.pitch }));
  if (!fallback.length || opts.ai === false) return fallback;

  const sig = `${indianWear ? "in" : "w"}:${owned.length}:${owned.map((o) => o.id).sort().join(",").length}:${base.map((b) => `${b.key}${b.looks}`).join(",")}`;
  const cache = (g.__atelierGapCache ??= new Map());
  const hit = cache.get(userId);
  if (hit && hit.sig === sig && Date.now() - hit.at < CACHE_MS) return hit.value;

  let value = fallback;
  try {
    if (aiStatus().text) {
      const res = await withTimeout(generateObject({
        task: "gap",
        system:
          "You are a concise menswear/womenswear stylist writing for a couture-magazine wardrobe app. Neutral voice, no persona. " +
          "For each suggested staple write a short headline (≤ 6 words) and a one-sentence why that mentions how many new looks it unlocks. Keep the given keys. " +
          OUTPUT_COPY_RULE,
        parts: [{ type: "text", text: JSON.stringify(base.map((b) => ({ key: b.key, label: b.label, looks: b.looks, occasions: Object.keys(b.byOccasion), pitch: b.pitch }))) }],
        schema: PhrasingSchema,
        schemaName: "gap_phrasing",
        maxTokens: 600,
        cacheSystem: true,
        prefer: settings.aiProvider,
      }), AI_TIMEOUT_MS);
      const byKey = new Map(res.suggestions.map((s) => [s.key, s]));
      value = fallback.map((f) => {
        const p = byKey.get(f.key);
        const headline = p ? plainCopy(p.headline) : "";
        const why = p ? plainCopy(p.why) : "";
        return headline && why ? { ...f, headline, why } : f;
      });
    }
  } catch {
    value = fallback; // AI unavailable / bad response → deterministic copy
  }
  cache.set(userId, { at: Date.now(), sig, value });
  return value;
}

/** "The one piece that unlocks the most." */
export async function topGap(userId: string): Promise<Phrased | null> {
  return (await gapSuggestions(userId, { limit: 1 }))[0] ?? null;
}
