/**
 * Pure post-processing for composer output: validate every proposed look against the rules,
 * repair what can be repaired, and fill gaps from the heuristic composer.
 * Guarantees: only pool items, valid looks, one per tier, no two identical looks.
 */
import { MAX_ACCESSORIES, isSareeDrape, slotOf, validateLook, type Slot } from "./rules";
import { completeLook, composeHeuristic, reasonFor, type HeuristicOptions } from "./heuristic";
import type { ComposedLook, LookTier, StylistContext, StylistItem } from "./types";
import { TIERS } from "./types";

/** Drop unknown ids, duplicates and slot conflicts (first item in a slot wins). */
export function pruneLook(itemIds: readonly string[], pool: ReadonlyMap<string, StylistItem>): string[] {
  const out: StylistItem[] = [];
  const count: Partial<Record<Slot, number>> = {};
  const seen = new Set<string>();
  const groupsUsed = new Set<string>();
  for (const id of itemIds) {
    const it = pool.get(id);
    if (!it || seen.has(id)) continue;
    const slot = slotOf(it);
    const n = count[slot] ?? 0;
    const hasFull = (count.full ?? 0) > 0;
    const fullIsSaree = out.some((o) => slotOf(o) === "full" && isSareeDrape(o));
    if (slot === "accessory") {
      if (n >= MAX_ACCESSORIES) continue;
      if ((it.categoryGroup === "watch" || it.categoryGroup === "bag") && groupsUsed.has(it.categoryGroup)) continue;
    } else if (n >= 1) continue;
    if (slot === "full" && ((count.top ?? 0) > 0 || (count.bottom ?? 0) > 0) && !(isSareeDrape(it) && !count.bottom)) continue;
    if ((slot === "top" || slot === "bottom") && hasFull && !(slot === "top" && fullIsSaree)) continue;
    seen.add(id);
    groupsUsed.add(it.categoryGroup);
    count[slot] = n + 1;
    out.push(it);
  }
  return out.map((o) => o.id);
}

export type FinalizeResult = { looks: ComposedLook[]; repaired: number; replaced: number };

const setKey = (ids: readonly string[]) => [...ids].sort().join(",");

export function finalizeLooks(
  proposed: readonly ComposedLook[],
  pool: readonly StylistItem[],
  ctx: StylistContext,
  opts: HeuristicOptions = {},
): FinalizeResult {
  const poolMap = new Map(pool.map((p) => [p.id, p]));
  const requireOuterwear = pool.some((p) => slotOf(p) === "outerwear");
  const exclude = new Set((opts.exclude ?? []).map(setKey));
  const used = new Set<string>();
  let repaired = 0;
  let replaced = 0;
  const out: ComposedLook[] = [];
  const fallback = composeHeuristic(pool, ctx, opts);

  for (const tier of TIERS) {
    const p = proposed.find((l) => l.tier === tier);
    let look: ComposedLook | null = null;
    if (p) {
      if (validateLook(p.itemIds, poolMap, ctx, { requireOuterwear }).valid) {
        look = { tier, itemIds: [...p.itemIds], reason: p.reason };
      } else {
        const pruned = pruneLook(p.itemIds, poolMap);
        const fixed = completeLook(pruned, pool, ctx, opts);
        if (fixed) {
          const changed = fixed.filter((id) => !p.itemIds.includes(id)).length + (p.itemIds.length - pruned.length);
          const items = fixed.map((id) => poolMap.get(id)!);
          look = { tier, itemIds: fixed, reason: changed <= 1 ? p.reason : reasonFor(tier, items, ctx) };
          repaired++;
        }
      }
    }
    if (look && (used.has(setKey(look.itemIds)) || exclude.has(setKey(look.itemIds)))) look = null;
    if (!look) {
      const alt = pickFallback(tier, fallback, used, exclude);
      if (alt) {
        look = alt;
        replaced++;
      }
    }
    if (look) {
      used.add(setKey(look.itemIds));
      out.push(look);
    }
  }
  return { looks: out, repaired, replaced };
}

function pickFallback(
  tier: LookTier,
  fallback: readonly ComposedLook[],
  used: ReadonlySet<string>,
  exclude: ReadonlySet<string>,
): ComposedLook | null {
  const ok = (l: ComposedLook) => !used.has(setKey(l.itemIds)) && !exclude.has(setKey(l.itemIds));
  const same = fallback.find((l) => l.tier === tier && ok(l));
  if (same) return same;
  const any = fallback.find(ok);
  return any ? { ...any, tier } : null;
}
