/**
 * Deterministic heuristic composer — the no-API-key fallback and the engine the tests/evals use.
 * Scores every (base × footwear × outerwear) combination on colour harmony, occasion formality,
 * learned pair scores, weather comfort and freshness, then picks Safe / Elevated / Wildcard.
 */
import {
  daysBetween,
  isAccessory,
  isDelicate,
  isRainy,
  lastWornOn,
  needsOuterwear,
  normalizeOccasion,
  occasionRule,
  slotOf,
  tempBand,
  validateLook,
  type Slot,
} from "./rules";
import { boldness, isNeutral, isPatterned, lookHarmony, primaryColor } from "./harmony";
import { lookPairScore } from "./pairs";
import type { ComposedLook, LookTier, PairScoreMap, StylistContext, StylistItem, WearRecord } from "./types";

export type HeuristicOptions = {
  pairScores?: PairScoreMap;
  wears?: readonly WearRecord[];
  /** Looks to avoid repeating (e.g. the previous batch on Reshuffle). */
  exclude?: readonly (readonly string[])[];
  /** Any string; changes tie-breaking jitter deterministically (Reshuffle passes a new seed). */
  seed?: string;
};

type Combo = {
  ids: string[];
  items: StylistItem[];
  baseKey: string;
  harmony: number;
  formality: number; // mean garment formality
  pairs: number;
  comfort: number;
  compat: number; // ≤ 0: penalties for pairings stylists avoid
  freshness: number; // 0..1
  boldness: number; // 0..1
  novelty: number; // 0..1 (low wear count)
  jitter: number;
  excludedPenalty: number;
};

const PER_SLOT = 8;
const FOOTWEAR_K = 5;
const OUTER_K = 4;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

const garmentSlots: ReadonlySet<Slot> = new Set(["top", "bottom", "full", "outerwear", "layer"]);

function itemPrior(item: StylistItem, ctx: StylistContext, target: number): number {
  const occ = normalizeOccasion(ctx.occasion);
  const tagged = (item.occasions ?? []).some((o) => normalizeOccasion(o) === occ) ? 0.4 : 0;
  return tagged - Math.abs(item.formality - target) * 0.5;
}

function topK(items: StylistItem[], k: number, ctx: StylistContext, target: number): StylistItem[] {
  return [...items]
    .sort((a, b) => itemPrior(b, ctx, target) - itemPrior(a, ctx, target) || a.id.localeCompare(b.id))
    .slice(0, k);
}

const ETHNIC_SHOE_RE = /mojari|jutti|juti|kolhapuri|nagra|khussa/i;
const TAILORED_OUTER_RE = /blazer|sport ?coat|suit jacket|tuxedo/i;
const SHORTS_RE = /shorts|skort/i;

/** Soft compatibility rules (penalties) a rules-valid look can still break. */
export function compatPenalty(items: readonly StylistItem[], ctx: StylistContext): number {
  const occ = normalizeOccasion(ctx.occasion);
  const isEth = (i: StylistItem) => i.categoryGroup.startsWith("ethnic") || i.categoryGroup === "drape";
  const garments = items.filter((i) => ["top", "bottom", "full"].includes(slotOf(i)));
  const top = garments.find((i) => slotOf(i) === "top");
  const bottom = garments.find((i) => slotOf(i) === "bottom");
  const shoe = items.find((i) => slotOf(i) === "footwear");
  const outer = items.find((i) => slotOf(i) === "outerwear");
  let p = 0;
  // Churidar/salwar want a kurta on top; a kurta over jeans/trousers is fine (Indo-western).
  if (bottom?.categoryGroup === "ethnic_bottom" && top && !isEth(top)) p -= 3;
  if (outer && TAILORED_OUTER_RE.test(`${outer.category} ${outer.name}`) && garments.some(isEth)) p -= 1.5;
  if (shoe && ETHNIC_SHOE_RE.test(`${shoe.category} ${shoe.name}`) && !garments.some(isEth)) p -= 1;
  const mean = garments.reduce((s, g) => s + g.formality, 0) / Math.max(1, garments.length);
  if (shoe) p -= Math.max(0, Math.abs(shoe.formality - mean) - 1);
  if (garments.length > 1) {
    const f = garments.map((g) => g.formality);
    p -= Math.max(0, Math.max(...f) - Math.min(...f) - 1.5);
  }
  if (occ !== "gym" && occ !== "lounge" && garments.some((g) => g.categoryGroup === "activewear")) p -= 1.5;
  if (ctx.weather && ctx.weather.feelsLikeC < 16 && bottom && SHORTS_RE.test(bottom.category)) p -= 1;
  if (occ === "gym" && outer && !needsOuterwear(ctx)) p -= 1;
  return p;
}

function buildCombos(pool: readonly StylistItem[], ctx: StylistContext, opts: HeuristicOptions): Combo[] {
  const rule = occasionRule(ctx.occasion);
  const by: Record<Slot, StylistItem[]> = {
    top: [], bottom: [], full: [], layer: [], outerwear: [], footwear: [], accessory: [],
  };
  for (const it of pool) by[slotOf(it)].push(it);

  const bases: StylistItem[][] = [];
  const tops = topK(by.top, PER_SLOT, ctx, rule.target);
  const bottoms = topK(by.bottom, PER_SLOT, ctx, rule.target);
  for (const t of tops) for (const b of bottoms) bases.push([t, b]);
  for (const f of topK(by.full, PER_SLOT, ctx, rule.target)) bases.push([f]);

  const shoes = topK(by.footwear, FOOTWEAR_K, ctx, rule.target);
  const mustLayer = needsOuterwear(ctx) && by.outerwear.length > 0;
  const outerOpts: (StylistItem | null)[] = mustLayer
    ? topK(by.outerwear, OUTER_K, ctx, rule.target)
    : [null, ...topK(by.outerwear, 2, ctx, rule.target)];

  const rainy = ctx.weather ? isRainy(ctx.weather) : false;
  const combos: Combo[] = [];
  const excludeSets = (opts.exclude ?? []).map((ids) => [...ids].sort().join(","));
  const excludeBases = new Set(
    (opts.exclude ?? []).map((ids) =>
      ids
        .map((id) => pool.find((p) => p.id === id))
        .filter((p): p is StylistItem => !!p && ["top", "bottom", "full"].includes(slotOf(p)))
        .map((p) => p.id)
        .sort()
        .join(","),
    ),
  );

  for (const base of bases) {
    for (const shoe of shoes) {
      for (const outer of outerOpts) {
        const items = [...base, shoe, ...(outer ? [outer] : [])];
        const ids = items.map((i) => i.id);
        const garments = items.filter((i) => garmentSlots.has(slotOf(i)));
        const formality = garments.reduce((s, i) => s + i.formality, 0) / Math.max(1, garments.length);
        let comfort = 0;
        if (rainy) comfort -= garments.filter(isDelicate).length * 0.4;
        if (outer && ctx.weather && tempBand(ctx.weather.feelsLikeC) === "warm") comfort -= 0.3;
        const fresh =
          items.reduce((s, i) => {
            const last = lastWornOn(i, opts.wears ?? []);
            const days = last ? daysBetween(last, ctx.date) : 60;
            return s + Math.min(1, Math.max(0, days) / 30);
          }, 0) / items.length;
        const bold = Math.max(0, ...items.map((i) => (primaryColor(i.colors) ? boldness(primaryColor(i.colors)!) : 0)));
        const patterned = items.some((i) => isPatterned(i.pattern)) ? 0.3 : 0;
        const novelty =
          items.reduce((s, i) => s + 1 / (1 + (i.wearCount ?? 0)), 0) / items.length;
        const baseKey = base.map((b) => b.id).sort().join(",");
        const setKey = [...ids].sort().join(",");
        const excludedPenalty = excludeSets.includes(setKey) ? 100 : excludeBases.has(baseKey) ? 1.5 : 0;
        combos.push({
          ids,
          items,
          baseKey,
          harmony: lookHarmony(items),
          formality,
          pairs: Math.tanh(lookPairScore(ids, opts.pairScores) / 4),
          comfort,
          compat: compatPenalty(items, ctx),
          freshness: fresh,
          boldness: Math.min(1, bold + patterned),
          novelty,
          jitter: opts.seed ? hash(`${opts.seed}:${setKey}`) : 0,
          excludedPenalty,
        });
      }
    }
  }
  return combos;
}

function scoreFor(tier: LookTier, c: Combo, ctx: StylistContext): number {
  const rule = occasionRule(ctx.occasion);
  const j = c.jitter * 0.6 - c.excludedPenalty + c.compat * 1.5;
  switch (tier) {
    case "safe":
      return c.harmony * 3 + c.pairs * 2 - Math.abs(c.formality - rule.target) * 1.5 + c.comfort + c.freshness * 0.5 + j;
    case "elevated": {
      const target = Math.min(rule.formality[1], rule.target + 0.75);
      const layered = c.items.some((i) => slotOf(i) === "outerwear" || slotOf(i) === "layer") ? 0.3 : 0;
      return c.harmony * 2.5 + c.pairs * 1.5 - Math.abs(c.formality - target) * 2 + layered + c.comfort + c.freshness * 0.5 + j;
    }
    case "wildcard":
      if (c.harmony < 0.45) return -Infinity;
      return c.boldness * 2.5 + c.novelty * 1.5 + c.harmony * 1.2 + c.pairs * 0.5 - Math.abs(c.formality - rule.target) * 0.8 + c.comfort + j;
  }
}

function overlap(a: readonly string[], b: readonly string[]): number {
  const s = new Set(a);
  return b.filter((x) => s.has(x)).length / Math.max(a.length, b.length);
}

/** Pick accessories for a look: best-harmonising, ≤ 1 watch/bag, `count` total. */
function addAccessories(
  base: StylistItem[],
  pool: readonly StylistItem[],
  count: number,
  ctx: StylistContext,
  opts: HeuristicOptions,
  preferStatement: boolean,
): StylistItem[] {
  if (count <= 0) return base;
  const rule = occasionRule(ctx.occasion);
  const acc = pool.filter(isAccessory);
  const layers = pool.filter((i) => slotOf(i) === "layer");
  const out = [...base];
  const scoreAcc = (a: StylistItem) =>
    lookHarmony([...out, a]) * 2 +
    Math.tanh(lookPairScore([...out.map((o) => o.id), a.id], opts.pairScores) / 4) -
    Math.abs(a.formality - rule.target) * 0.4 +
    (preferStatement ? (a.statementLevel ?? 2) * 0.15 : -(a.statementLevel ?? 2) * 0.05) +
    (opts.seed ? hash(`${opts.seed}:${a.id}`) * 0.3 : 0);

  // An ethnic look may take a dupatta/stole on the elevated tier.
  const ethnic = out.some((i) => i.categoryGroup.startsWith("ethnic"));
  if (preferStatement && ethnic && layers.length) {
    const best = [...layers].sort((a, b) => scoreAcc(b) - scoreAcc(a) || a.id.localeCompare(b.id))[0];
    out.push(best);
  }
  const used = new Set<string>();
  for (let n = 0; n < count; n++) {
    const choices = acc
      .filter((a) => !out.includes(a))
      .filter((a) => !((a.categoryGroup === "watch" || a.categoryGroup === "bag") && used.has(a.categoryGroup)));
    if (!choices.length) break;
    const best = choices.sort((a, b) => scoreAcc(b) - scoreAcc(a) || a.id.localeCompare(b.id))[0];
    used.add(best.categoryGroup);
    out.push(best);
  }
  return out;
}

const OCCASION_PHRASE: Record<string, string> = {
  office: "the office",
  casual: "an easy day",
  date: "a date",
  party: "the party",
  wedding: "the wedding",
  celebration: "the celebration",
  gym: "a workout",
  travel: "travel",
  formal: "a formal evening",
  lounge: "a slow day in",
};

function describe(item: StylistItem): string {
  const c = primaryColor(item.colors);
  const name = item.name?.trim() || item.category;
  const colourWord = c?.name.toLowerCase().split(/\s+/).pop() ?? "";
  if (c && !name.toLowerCase().includes(colourWord)) return `${c.name.toLowerCase()} ${name.toLowerCase()}`;
  return name.toLowerCase();
}

function weatherClause(items: StylistItem[], ctx: StylistContext): string {
  const w = ctx.weather;
  if (!w) return "";
  const outer = items.find((i) => slotOf(i) === "outerwear");
  const shoe = items.find((i) => slotOf(i) === "footwear");
  if (isRainy(w) && shoe) return `, with closed ${shoe.category.toLowerCase()} for the rain`;
  if (outer && w.feelsLikeC < 15) return `, layered under the ${describe(outer)} against the chill`;
  if (tempBand(w.feelsLikeC) === "hot") return ", kept light for the heat";
  return "";
}

export function reasonFor(tier: LookTier, items: StylistItem[], ctx: StylistContext): string {
  const occ = OCCASION_PHRASE[normalizeOccasion(ctx.occasion)] ?? ctx.occasion;
  const garments = items.filter((i) => ["top", "bottom", "full"].includes(slotOf(i)));
  const lead = garments.map(describe).join(" with ");
  const wc = weatherClause(items, ctx);
  const extra =
    items.find((i) => slotOf(i) === "outerwear" && !wc.includes(describe(i))) ??
    items.find((i) => slotOf(i) === "layer") ??
    [...items].filter(isAccessory).sort((a, b) => (b.statementLevel ?? 0) - (a.statementLevel ?? 0))[0];
  if (tier === "safe") return capitalise(`${lead}, a reliable, well-balanced pairing for ${occ}${wc}.`);
  if (tier === "elevated") {
    const polish = extra ? `${describe(extra)} adds polish` : "sharper lines add polish";
    return capitalise(`${lead}, one step dressier. The ${polish} for ${occ}${wc}.`);
  }
  const focal = [...items].sort((a, b) => focalScore(b) - focalScore(a))[0];
  const anchor = items.find((i) => i !== focal && primaryColor(i.colors) && isNeutral(primaryColor(i.colors)!));
  return capitalise(
    `A bolder look led by the ${describe(focal)}${anchor ? `, grounded by the ${describe(anchor)}` : ""}${wc}.`,
  );
}

const focalScore = (i: StylistItem) =>
  (primaryColor(i.colors) ? boldness(primaryColor(i.colors)!) : 0) + (isPatterned(i.pattern) ? 0.3 : 0);
const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const ACCESSORY_COUNT: Record<LookTier, number> = { safe: 1, elevated: 2, wildcard: 1 };

/**
 * Compose up to three distinct looks (Safe, Elevated, Wildcard) from an already-filtered pool.
 * Returns fewer than three only when the pool can't produce distinct valid looks.
 */
export function composeHeuristic(
  pool: readonly StylistItem[],
  ctx: StylistContext,
  opts: HeuristicOptions = {},
): ComposedLook[] {
  const combos = buildCombos(pool, ctx, opts);
  if (!combos.length) return [];
  const poolMap = new Map(pool.map((p) => [p.id, p]));
  const requireOuterwear = pool.some((p) => slotOf(p) === "outerwear");
  const chosen: { tier: LookTier; combo: Combo; items: StylistItem[] }[] = [];
  const excludedLooks = new Set((opts.exclude ?? []).map((ids) => [...ids].sort().join(",")));

  for (const tier of ["safe", "elevated", "wildcard"] as const) {
    const ranked = combos
      .map((c) => ({ c, s: scoreFor(tier, c, ctx) }))
      .filter((x) => Number.isFinite(x.s) && x.c.excludedPenalty < 100)
      .sort((a, b) => b.s - a.s || a.c.ids.join().localeCompare(b.c.ids.join()));
    // Progressive relaxation of distinctness: new base → low overlap → any different set.
    const tests: ((c: Combo) => boolean)[] = [
      (c) => chosen.every((x) => x.combo.baseKey !== c.baseKey),
      (c) => chosen.every((x) => overlap(x.combo.ids, c.ids) < 0.5),
      (c) => chosen.every((x) => x.combo.ids.slice().sort().join() !== c.ids.slice().sort().join()),
    ];
    // The finished look (with accessories) must be valid and must not repeat an excluded look exactly —
    // combo-level penalties can't see accessories, so a Reshuffle could otherwise re-propose a look that
    // finalizeLooks then drops, leaving fewer than three. Fall through to the next-best combo instead.
    let found: { combo: Combo; items: StylistItem[] } | undefined;
    for (const t of tests) {
      for (const x of ranked) {
        if (!t(x.c)) continue;
        const items = addAccessories(x.c.items, pool, ACCESSORY_COUNT[tier], ctx, opts, tier !== "safe");
        const ids = items.map((i) => i.id);
        if (excludedLooks.has([...ids].sort().join(","))) continue;
        if (!validateLook(ids, poolMap, ctx, { requireOuterwear }).valid) continue;
        found = { combo: x.c, items };
        break;
      }
      if (found) break;
    }
    if (!found) continue;
    chosen.push({ tier, ...found });
  }

  return chosen.map(({ tier, items }) => ({ tier, itemIds: items.map((i) => i.id), reason: reasonFor(tier, items, ctx) }));
}

/**
 * Fill the missing slots of a partial look with the best candidates (used to repair model output).
 * Returns null when it can't be completed.
 */
export function completeLook(
  partial: readonly string[],
  pool: readonly StylistItem[],
  ctx: StylistContext,
  opts: HeuristicOptions = {},
): string[] | null {
  const poolMap = new Map(pool.map((p) => [p.id, p]));
  const keep = partial.map((id) => poolMap.get(id)).filter((i): i is StylistItem => !!i);
  const has = (s: Slot) => keep.some((i) => slotOf(i) === s);
  const requireOuterwear = pool.some((p) => slotOf(p) === "outerwear");
  const best = (slot: Slot) => {
    const options = pool.filter((p) => slotOf(p) === slot && !keep.includes(p));
    return options
      .map((o) => ({
        o,
        s: lookHarmony([...keep, o]) * 2 + Math.tanh(lookPairScore([...keep.map((k) => k.id), o.id], opts.pairScores) / 4) -
          Math.abs(o.formality - occasionRule(ctx.occasion).target) * 0.5,
      }))
      .sort((a, b) => b.s - a.s || a.o.id.localeCompare(b.o.id))[0]?.o;
  };
  if (!has("full")) {
    for (const s of ["top", "bottom"] as const) {
      if (!has(s)) {
        const b = best(s);
        if (!b) return null;
        keep.push(b);
      }
    }
  }
  if (!has("footwear")) {
    const b = best("footwear");
    if (!b) return null;
    keep.push(b);
  }
  if (requireOuterwear && needsOuterwear(ctx) && !has("outerwear")) {
    const b = best("outerwear");
    if (b) keep.push(b);
  }
  const ids = keep.map((k) => k.id);
  return validateLook(ids, poolMap, ctx, { requireOuterwear }).valid ? ids : null;
}
