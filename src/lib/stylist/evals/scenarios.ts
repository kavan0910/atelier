/**
 * Fixed stylist eval set (SPEC §12). Each scenario = wardrobe + context + assertions.
 * Run by vitest against the heuristic composer, and by `scripts/eval-stylist.ts` against Claude.
 */
import { filterCandidates, slotOf, validateLook, isRainy, isOpenShoe, isSuede } from "../rules";
import { finalizeLooks } from "../finalize";
import type { ComposedLook, StylistContext, StylistItem, WearRecord } from "../types";
import { WARDROBE, weather } from "./fixtures";

export type Composer = (pool: StylistItem[], ctx: StylistContext, wears: WearRecord[]) => Promise<ComposedLook[]> | ComposedLook[];

export type Scenario = {
  name: string;
  ctx: StylistContext;
  wardrobe?: StylistItem[];
  wears?: WearRecord[];
  /** Return human-readable failures for one look (empty = pass). */
  checkLook?: (items: StylistItem[], ctx: StylistContext) => string[];
  /** Return failures for the batch. */
  checkBatch?: (looks: { tier: string; items: StylistItem[] }[]) => string[];
};

const ids = (items: StylistItem[]) => items.map((i) => i.id).join(", ");
const garments = (items: StylistItem[]) => items.filter((i) => ["top", "bottom", "full"].includes(slotOf(i)));

export const SCENARIOS: Scenario[] = [
  {
    name: "Cold rainy office day",
    ctx: { date: "2026-11-28", occasion: "office", weather: weather({ tempC: 7, feelsLikeC: 4, precipitationProb: 85, code: 63 }) },
    checkLook: (items) => {
      const f: string[] = [];
      if (!items.some((i) => slotOf(i) === "outerwear")) f.push("missing outerwear at 4°C");
      if (items.some(isSuede)) f.push("suede in rain");
      if (items.some(isOpenShoe)) f.push("open shoes in rain");
      if (garments(items).some((g) => g.formality < 3)) f.push(`too casual for office: ${ids(items)}`);
      return f;
    },
  },
  {
    name: "Hot weekend casual",
    ctx: { date: "2026-06-14", occasion: "casual", weather: weather({ tempC: 33, feelsLikeC: 36, precipitationProb: 5, code: 0 }) },
    checkLook: (items) => {
      const f: string[] = [];
      if (items.some((i) => slotOf(i) === "outerwear")) f.push("outerwear in 36°C");
      if (garments(items).some((g) => g.warmth > 2)) f.push(`too warm: ${ids(items)}`);
      return f;
    },
  },
  {
    name: "Winter wedding",
    ctx: { date: "2026-12-12", occasion: "wedding", weather: weather({ tempC: 18, feelsLikeC: 17, precipitationProb: 0, code: 1 }) },
    checkLook: (items) => {
      const f: string[] = [];
      for (const g of garments(items)) {
        const ethnic = g.categoryGroup.startsWith("ethnic") || g.categoryGroup === "drape";
        if (!ethnic && g.formality < 4) f.push(`casual Western piece at a wedding: ${g.id}`);
        if (g.formality < 4) f.push(`under-dressed: ${g.id}`);
      }
      const shoe = items.find((i) => slotOf(i) === "footwear");
      if (shoe && shoe.formality < 3) f.push(`casual shoes at a wedding: ${shoe.id}`);
      return f;
    },
  },
  {
    name: "Gym session",
    ctx: { date: "2026-11-28", occasion: "gym", weather: weather({ feelsLikeC: 16 }) },
    checkLook: (items) => {
      const f: string[] = [];
      const shoe = items.find((i) => slotOf(i) === "footwear");
      if (shoe?.id !== "trainers" && shoe?.id !== "sneakers-white") f.push(`wrong gym shoes: ${shoe?.id}`);
      if (items.some((i) => i.formality > 2 && i.categoryGroup !== "watch")) f.push(`dressy piece at gym: ${ids(items)}`);
      return f;
    },
  },
  {
    name: "Festive evening, sherwani resting & kurta in laundry",
    ctx: { date: "2026-11-08", occasion: "Diwali dinner", weather: weather({ feelsLikeC: 22 }) },
    wardrobe: WARDROBE.map((i) => (i.id === "churidar-white" ? { ...i, laundry: "laundry" as const } : i)),
    wears: [{ itemIds: ["sherwani-maroon", "mojari-gold"], wornOn: "2026-10-25" }],
    checkLook: (items) => {
      const f: string[] = [];
      if (items.some((i) => i.id === "sherwani-maroon")) f.push("festive piece within 30-day cooldown");
      if (items.some((i) => i.id === "churidar-white")) f.push("item in laundry");
      return f;
    },
  },
  {
    name: "Rainy date night",
    ctx: { date: "2026-08-02", occasion: "date", weather: weather({ tempC: 21, feelsLikeC: 21, precipitationProb: 70, code: 61, isDay: false }) },
    checkLook: (items) => {
      const f: string[] = [];
      if (items.some(isSuede)) f.push("suede in rain");
      if (items.some(isOpenShoe)) f.push("open shoes in rain");
      return f;
    },
  },
  {
    name: "Mild office, recent wears respected",
    ctx: { date: "2026-11-28", occasion: "office", weather: weather({ feelsLikeC: 17 }) },
    wears: [{ itemIds: ["oxford-blue", "chinos-khaki", "derby-brown"], wornOn: "2026-11-27" }],
    checkLook: (items) => {
      const f: string[] = [];
      if (items.some((i) => i.id === "oxford-blue")) f.push("top worn yesterday (4-day cooldown)");
      if (items.some((i) => i.id === "chinos-khaki")) f.push("bottom worn yesterday (2-day cooldown)");
      return f;
    },
  },
  {
    name: "Travel day, mild and dry",
    ctx: { date: "2026-11-28", occasion: "flight to Toronto", weather: weather({ feelsLikeC: 13 }) },
    checkLook: (items) => (garments(items).some((g) => g.formality > 3) ? ["over-dressed for travel"] : []),
  },
];

export type ScenarioResult = { name: string; failures: string[]; looks: { tier: string; items: StylistItem[]; reason: string }[] };

/** Filter → compose → finalize → assert. Generic checks apply to every scenario. */
export async function runScenario(s: Scenario, compose: Composer): Promise<ScenarioResult> {
  const wardrobe = s.wardrobe ?? WARDROBE;
  const wears = s.wears ?? [];
  const { candidates } = filterCandidates(wardrobe, s.ctx, { wears });
  const proposed = await compose(candidates, s.ctx, wears);
  const { looks } = finalizeLooks(proposed, candidates, s.ctx, { wears });
  const byId = new Map(wardrobe.map((w) => [w.id, w]));
  const pool = new Map(candidates.map((c) => [c.id, c]));
  const failures: string[] = [];
  const resolved = looks.map((l) => ({ tier: l.tier, reason: l.reason, items: l.itemIds.map((id) => byId.get(id)!).filter(Boolean) }));

  if (looks.length !== 3) failures.push(`expected 3 looks, got ${looks.length}`);
  const tiers = new Set(looks.map((l) => l.tier));
  if (tiers.size !== looks.length) failures.push("duplicate tiers");
  const keys = new Set(looks.map((l) => [...l.itemIds].sort().join()));
  if (keys.size !== looks.length) failures.push("identical looks in one batch");
  const requireOuterwear = candidates.some((c) => slotOf(c) === "outerwear");
  for (const l of looks) {
    const v = validateLook(l.itemIds, pool, s.ctx, { requireOuterwear });
    if (!v.valid) failures.push(`${l.tier} invalid: ${JSON.stringify(v.errors)}`);
    if (!l.reason.trim()) failures.push(`${l.tier} has no reason`);
  }
  for (const r of resolved) {
    for (const f of s.checkLook?.(r.items, s.ctx) ?? []) failures.push(`${r.tier}: ${f}`);
  }
  failures.push(...(s.checkBatch?.(resolved) ?? []));
  if (s.ctx.weather && isRainy(s.ctx.weather)) {
    for (const r of resolved) if (r.items.some(isSuede)) failures.push(`${r.tier}: suede in rain`);
  }
  return { name: s.name, failures: [...new Set(failures)], looks: resolved };
}
