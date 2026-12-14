/**
 * Trip capsule builder (pure, deterministic, unit-tested).
 *
 * Problem: choose a minimal set of garments + shoes such that every trip day has a rules-valid look
 * made only from that set. It's set-cover-like (NP-hard in general), so we:
 *   1. enumerate valid candidate looks per day (rules engine: weather, occasion, validity),
 *   2. greedily cover the most constrained days first, picking the look that adds the fewest new
 *      items (ties → most versatile items, i.e. usable on the most days),
 *   3. prune: drop any packed item whose removal still leaves every day covered (irredundant set),
 *   4. assign each day an outfit from the capsule, rotating pieces where the capsule allows.
 * Laundry and cooldown are ignored — you're packing, not wearing today.
 */
import { filterCandidates, needsOuterwear, slotOf, validateLook } from "../stylist/rules";
import type { StylistContext, StylistItem, Weather } from "../stylist/types";

export type PackDay = {
  date: string;
  occasion: string;
  weather?: Weather | null;
  /** Effective "Include Indian wear" (false = leave Indian pieces at home). Undefined = no filtering. */
  indianWear?: boolean;
};

export type CapsuleDay = { date: string; occasion: string; itemIds: string[] };

export type CapsuleResult = {
  /** Packed item ids (garments, outerwear, shoes). */
  itemIds: string[];
  days: CapsuleDay[];
  /** Dates no outfit in the wardrobe could cover (e.g. no wedding wear). */
  uncovered: string[];
};

export type CapsuleOptions = {
  /** Cap on enumerated looks per day (keeps big wardrobes fast). */
  maxLooksPerDay?: number;
};

const PACKABLE = (i: StylistItem) => {
  const s = slotOf(i);
  return s !== "accessory" && s !== "layer";
};

type DayLooks = { day: PackDay; ctx: StylistContext; looks: string[][] };

/** Every valid look (base + shoes [+ outerwear when needed]) for one day. */
export function candidateLooks(items: readonly StylistItem[], day: PackDay, max = 600): string[][] {
  const ctx: StylistContext = { date: day.date, occasion: day.occasion, weather: day.weather ?? null, indianWear: day.indianWear };
  // Packing ignores laundry state and wear history.
  const fresh = items.filter(PACKABLE).map((i) => ({ ...i, laundry: "clean" as const, wornAt: null }));
  const pool = filterCandidates(fresh, ctx, { wears: [], seenBy: "strict" }).candidates;
  const by = (s: string) => pool.filter((i) => slotOf(i) === s).sort((a, b) => a.id.localeCompare(b.id));
  const tops = by("top");
  const bottoms = by("bottom");
  const fulls = by("full");
  const shoes = by("footwear");
  const outers = by("outerwear");
  const wantOuter = needsOuterwear(ctx) && outers.length > 0;
  const bases: string[][] = [...fulls.map((f) => [f.id])];
  for (const t of tops) for (const b of bottoms) bases.push([t.id, b.id]);
  const map = new Map(pool.map((p) => [p.id, p as StylistItem]));
  const out: string[][] = [];
  for (const base of bases) {
    for (const sh of shoes) {
      const layers = wantOuter ? outers.map((o) => [o.id]) : [[]];
      for (const l of layers) {
        const look = [...base, sh.id, ...l];
        if (validateLook(look, map, ctx, { requireOuterwear: wantOuter }).valid) out.push(look);
        if (out.length >= max) return out;
      }
    }
  }
  return out;
}

const covered = (looks: string[][], set: ReadonlySet<string>) => looks.some((l) => l.every((id) => set.has(id)));

export function buildCapsule(items: readonly StylistItem[], days: readonly PackDay[], opts: CapsuleOptions = {}): CapsuleResult {
  const max = opts.maxLooksPerDay ?? 600;
  const perDay: DayLooks[] = days.map((day) => ({
    day,
    ctx: { date: day.date, occasion: day.occasion, weather: day.weather ?? null, indianWear: day.indianWear },
    looks: candidateLooks(items, day, max),
  }));

  // Versatility: on how many days can each item take part in a valid look?
  const versatility = new Map<string, number>();
  for (const d of perDay) {
    const ids = new Set(d.looks.flat());
    for (const id of ids) versatility.set(id, (versatility.get(id) ?? 0) + 1);
  }
  const vers = (id: string) => versatility.get(id) ?? 0;

  // 1–2. Greedy cover, most constrained day first.
  const packed = new Set<string>();
  const order = perDay.filter((d) => d.looks.length).sort((a, b) => a.looks.length - b.looks.length || a.day.date.localeCompare(b.day.date));
  for (const d of order) {
    if (covered(d.looks, packed)) continue;
    let best: string[] | null = null;
    let bestNew = Infinity;
    let bestVers = -Infinity;
    for (const look of d.looks) {
      const fresh = look.filter((id) => !packed.has(id));
      const v = fresh.reduce((s, id) => s + vers(id), 0) / Math.max(1, fresh.length);
      if (fresh.length < bestNew || (fresh.length === bestNew && v > bestVers)) {
        best = look;
        bestNew = fresh.length;
        bestVers = v;
      }
    }
    for (const id of best ?? []) packed.add(id);
  }

  // 3. Prune redundant items (least versatile first).
  const coverable = perDay.filter((d) => d.looks.length);
  for (const id of [...packed].sort((a, b) => vers(a) - vers(b) || a.localeCompare(b))) {
    packed.delete(id);
    if (!coverable.every((d) => covered(d.looks, packed))) packed.add(id);
  }

  // 4. Assign outfits, rotating: minimise overlap with the previous day's garments.
  let prev: string[] = [];
  const outDays: CapsuleDay[] = perDay.map((d) => {
    const options = d.looks.filter((l) => l.every((id) => packed.has(id)));
    if (!options.length) return { date: d.day.date, occasion: d.day.occasion, itemIds: [] };
    const overlap = (l: string[]) => l.filter((id) => prev.includes(id) && slotOf(itemById(items, id)!) !== "footwear").length;
    const pick = [...options].sort((a, b) => overlap(a) - overlap(b) || a.join().localeCompare(b.join()))[0];
    prev = pick;
    return { date: d.day.date, occasion: d.day.occasion, itemIds: pick };
  });

  const itemIds = [...packed].sort((a, b) => slotRank(items, a) - slotRank(items, b) || a.localeCompare(b));
  return { itemIds, days: outDays, uncovered: perDay.filter((d) => !d.looks.length).map((d) => d.day.date) };
}

function itemById(items: readonly StylistItem[], id: string) {
  return items.find((i) => i.id === id);
}

const SLOT_ORDER = ["full", "top", "bottom", "outerwear", "footwear"];
function slotRank(items: readonly StylistItem[], id: string): number {
  const it = itemById(items, id);
  return it ? SLOT_ORDER.indexOf(slotOf(it)) : 99;
}

/** True when every coverable day has a look entirely inside `itemIds` (used by tests and AI-refinement checks). */
export function capsuleCoversDays(items: readonly StylistItem[], days: readonly PackDay[], itemIds: readonly string[]): boolean {
  const set = new Set(itemIds);
  return days.every((d) => {
    const looks = candidateLooks(items, d);
    return !looks.length || covered(looks, set);
  });
}
