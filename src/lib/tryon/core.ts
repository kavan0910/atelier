/**
 * Pure try-on helpers (no I/O): cache keys, layer ordering, the daily cost cap and the per-user concurrency guard.
 * Kept free of `server-only` so they are trivially unit-testable.
 */
import { createHash } from "node:crypto";
import type { CategoryGroup } from "../db/schema";

/**
 * Cost guard: AI renders per user per (server-local) day, shared by try-on and the portrait avatar (a look's full
 * turn is up to 6 portrait renders). Cache hits are free. Override with ATELIER_RENDER_DAILY_LIMIT (the older
 * TRYON_DAILY_LIMIT still works).
 */
export const TRYON_DAILY_LIMIT_DEFAULT = 40;
/** Most try-on engines degrade badly beyond a handful of garments. */
export const TRYON_MAX_GARMENTS = 6;

export function dailyLimit(env: Record<string, string | undefined> = process.env): number {
  const raw = env.ATELIER_RENDER_DAILY_LIMIT?.trim() || env.TRYON_DAILY_LIMIT?.trim();
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : TRYON_DAILY_LIMIT_DEFAULT;
}

/**
 * Cache key = sha256(person photo bytes + sorted unique item ids + provider). Same photo + same pieces (any order)
 * + same engine → same render. A new body photo or a different engine invalidates naturally.
 */
export function tryOnCacheKey(personPhoto: Uint8Array, itemIds: readonly string[], provider: string): string {
  const ids = [...new Set(itemIds)].sort();
  return createHash("sha256")
    .update(personPhoto)
    .update("\0items:")
    .update(JSON.stringify(ids))
    .update("\0provider:")
    .update(provider)
    .digest("hex");
}

/** Wearing order, base layers first. Lower = closer to the skin. */
const LAYER_RANK: Record<CategoryGroup, number> = {
  activewear: 0,
  top: 1,
  one_piece: 1,
  bottom: 2,
  ethnic_bottom: 2,
  ethnic_top: 3,
  ethnic_set: 3,
  drape: 4,
  outerwear: 5,
  footwear: 6,
  bag: 7,
  accessory: 7,
  watch: 8,
  jewellery: 8,
};

/** Least important pieces get dropped first when an outfit exceeds TRYON_MAX_GARMENTS. */
const DROP_PRIORITY: CategoryGroup[] = ["jewellery", "watch", "accessory", "bag", "footwear"];

export function layerRank(group: CategoryGroup): number {
  return LAYER_RANK[group] ?? 5;
}

/** Stable sort base → outer; caps the count by dropping small accessories first. */
export function orderLayers<T extends { categoryGroup: CategoryGroup }>(items: readonly T[], max = TRYON_MAX_GARMENTS): T[] {
  let kept = items.map((item, i) => ({ item, i }));
  for (const group of DROP_PRIORITY) {
    while (kept.length > max) {
      const idx = kept.findLastIndex((k) => k.item.categoryGroup === group);
      if (idx < 0) break;
      kept.splice(idx, 1);
    }
  }
  kept = kept.slice(0, Math.max(0, max));
  return kept.sort((a, b) => layerRank(a.item.categoryGroup) - layerRank(b.item.categoryGroup) || a.i - b.i).map((k) => k.item);
}

/** Start of the server-local calendar day containing `now` (epoch ms). */
export function startOfDay(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export type Usage = { used: number; limit: number; remaining: number };

export function usageFrom(used: number, limit: number): Usage {
  return { used, limit, remaining: Math.max(0, limit - used) };
}

/** In-process "one at a time per key" guard (one Node process serves Atelier). */
export class InFlight {
  private keys = new Set<string>();
  tryAcquire(key: string): boolean {
    if (this.keys.has(key)) return false;
    this.keys.add(key);
    return true;
  }
  release(key: string): void {
    this.keys.delete(key);
  }
  has(key: string): boolean {
    return this.keys.has(key);
  }
}

export function garmentDescription(item: { name?: string | null; category: string; colors?: { name: string }[] | null; pattern?: string | null; fabric?: string | null }): string {
  const colours = (item.colors ?? []).map((c) => c.name).filter(Boolean).slice(0, 2).join(" and ");
  const bits = [colours, item.pattern && item.pattern !== "solid" ? item.pattern : "", item.fabric ?? "", item.name?.trim() || item.category];
  return bits.filter(Boolean).join(" ").replace(/\s+/g, " ").trim().slice(0, 160);
}
