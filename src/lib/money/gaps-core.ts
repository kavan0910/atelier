/**
 * Gap analysis, pure and deterministic (SPEC §10: "this one piece unlocks N new looks").
 *
 * A "look" here is a base (top + bottom, or a full piece) + footwear, plus the candidate itself when it is a
 * layer / outerwear / accessory. A candidate's looks are counted per occasion with the stylist rules
 * (filterCandidates + validateLook, no weather, laundry/cooldown ignored) and a colour-harmony floor,
 * then unioned across occasions. Every look containing the candidate is new by definition.
 *
 * Bounded: per occasion the owned pool is filtered once; per candidate each partner slot is capped to the
 * K most harmonious, formality-appropriate pieces. ~O(occasions × K³) per candidate.
 */
import type { CategoryGroup, Color } from "../db/schema";
import { colorPairHarmony, lookHarmony } from "../stylist/harmony";
import { filterCandidates, normalizeOccasion, occasionRule, rejectReasons, slotOf, validateLook, type OccasionKey, type Slot } from "../stylist/rules";
import type { StylistContext, StylistItem } from "../stylist/types";
import { colorFamily } from "../wardrobe/color";

export const PARTNER_CAP = 6;
export const HARMONY_MIN = 0.5;
export const MAX_OCCASIONS = 6;
const FIXED_DATE = "2000-01-01";

export type GapOptions = {
  partnerCap?: number;
  harmonyMin?: number;
  /** Effective "Include Indian wear". false = Indian pieces are neither partners nor suggestions. Default false. */
  indianWear?: boolean;
};

/** Strip state (laundry, cooldown) so analysis is about the wardrobe, not today's laundry basket. */
export function neutralize<T extends StylistItem>(it: T): T {
  return { ...it, laundry: "clean", wornAt: null, cooldownDays: 0 };
}

/** Occasions the owner dresses for, weighted by how many owned pieces carry them. */
export function occasionWeights(owned: readonly StylistItem[]): Map<OccasionKey, number> {
  const w = new Map<OccasionKey, number>();
  for (const it of owned) for (const o of it.occasions ?? []) {
    const k = normalizeOccasion(o);
    w.set(k, (w.get(k) ?? 0) + 1);
  }
  if (!w.size) for (const k of ["casual", "office", "date", "party"] as const) w.set(k, 1);
  return w;
}

export function topOccasions(weights: Map<OccasionKey, number>, extra: readonly string[] = [], max = MAX_OCCASIONS): OccasionKey[] {
  const ranked = [...weights.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
  const out: OccasionKey[] = [];
  for (const k of [...ranked.slice(0, max), "casual" as const, ...extra.map(normalizeOccasion)]) if (!out.includes(k)) out.push(k);
  return out;
}

type SlotLists = Record<Slot, StylistItem[]>;
type OccasionPool = { key: OccasionKey; ctx: StylistContext; target: number; lists: SlotLists; map: Map<string, StylistItem> };

const emptyLists = (): SlotLists => ({ top: [], bottom: [], full: [], layer: [], outerwear: [], footwear: [], accessory: [] });

/** Pre-filter the owned wardrobe once per occasion. Reuse the result across many candidates. */
export function buildPools(owned: readonly StylistItem[], occasions: readonly OccasionKey[], indianWear = false): OccasionPool[] {
  const clean = owned.map(neutralize);
  return occasions.map((key) => {
    const ctx: StylistContext = { date: FIXED_DATE, occasion: key, weather: null, indianWear };
    const { candidates } = filterCandidates(clean, ctx);
    const lists = emptyLists();
    for (const it of candidates) lists[slotOf(it)].push(it);
    return { key, ctx, target: occasionRule(key).target, lists, map: new Map(candidates.map((c) => [c.id, c])) };
  });
}

const primary = (it: StylistItem): Color | null => it.colors[0] ?? null;
function pairH(a: StylistItem, b: StylistItem): number {
  const x = primary(a), y = primary(b);
  return x && y ? colorPairHarmony(x, y) : 0.8;
}

/** K best partners for `anchor` from a slot list: harmony with the anchor, closeness to the occasion target, id. */
function partners(list: readonly StylistItem[], anchor: StylistItem, target: number, k: number): StylistItem[] {
  if (list.length <= k) return [...list];
  return list
    .map((it) => ({ it, s: pairH(anchor, it) - Math.abs(it.formality - target) * 0.15 }))
    .sort((a, b) => b.s - a.s || (a.it.id < b.it.id ? -1 : 1))
    .slice(0, k)
    .map((x) => x.it);
}

export type Unlock = { count: number; byOccasion: Partial<Record<OccasionKey, number>>; example: string[] | null };

/** New looks the candidate unlocks across the given occasion pools (owned items only as partners). */
export function unlocksFor(candidate: StylistItem, pools: readonly OccasionPool[], opts: GapOptions = {}): Unlock {
  const k = opts.partnerCap ?? PARTNER_CAP;
  const hMin = opts.harmonyMin ?? HARMONY_MIN;
  const x = neutralize(candidate);
  const slot = slotOf(x);
  const keys = new Set<string>();
  const byOccasion: Unlock["byOccasion"] = {};
  let example: string[] | null = null;

  for (const pool of pools) {
    if (pool.map.has(x.id)) continue; // already owned — not a new piece
    if (rejectReasons(x, pool.ctx).length) continue;
    const map = new Map(pool.map);
    map.set(x.id, x);
    const L = pool.lists;
    const pick = (s: Slot) => partners(L[s], x, pool.target, k);

    const bases: StylistItem[][] = [];
    let shoes: StylistItem[] = [];
    let extra: StylistItem[] = [];
    if (slot === "top") {
      for (const b of pick("bottom")) bases.push([x, b]);
      shoes = pick("footwear");
    } else if (slot === "bottom") {
      for (const t of pick("top")) bases.push([t, x]);
      shoes = pick("footwear");
    } else if (slot === "full") {
      bases.push([x]);
      shoes = pick("footwear");
    } else {
      const tops = pick("top"), bottoms = pick("bottom");
      for (const t of tops) for (const b of bottoms) bases.push([t, b]);
      for (const f of pick("full")) bases.push([f]);
      if (slot === "footwear") shoes = [x];
      else {
        shoes = pick("footwear");
        extra = [x];
      }
    }

    let n = 0;
    for (const base of bases) {
      for (const s of shoes) {
        const look = [...base, s, ...extra];
        if (!look.includes(x)) continue;
        const ids = look.map((i) => i.id);
        if (!validateLook(ids, map, pool.ctx, { requireOuterwear: false }).valid) continue;
        if (lookHarmony(look) < hMin) continue;
        const key = [...ids].sort().join("|");
        if (!keys.has(key)) {
          keys.add(key);
          example ??= ids;
        }
        n++;
      }
    }
    if (n) byOccasion[pool.key] = n;
  }
  return { count: keys.size, byOccasion, example };
}

/** Convenience: unlocks for several candidates against one owned wardrobe (pools built once). */
export function unlocksForMany(owned: readonly StylistItem[], candidates: readonly StylistItem[], opts: GapOptions & { occasions?: OccasionKey[] } = {}): Map<string, Unlock> {
  const weights = occasionWeights(owned);
  const extra = candidates.flatMap((c) => c.occasions ?? []);
  const occasions = opts.occasions ?? topOccasions(weights, extra);
  const pools = buildPools(owned, occasions, opts.indianWear ?? false);
  const out = new Map<string, Unlock>();
  for (const c of candidates) {
    const own = new Set(topOccasions(weights, c.occasions ?? []));
    out.set(c.id, unlocksFor(c, pools.filter((p) => own.has(p.key)), opts));
  }
  return out;
}

// ───────────────────────── archetype gaps ─────────────────────────

export type Climate = { cold: boolean; rainy: boolean; hot: boolean };
export type Frame = "masculine" | "feminine" | "neutral";

export type Archetype = {
  key: string;
  label: string;
  /** One-line deterministic pitch. */
  pitch: string;
  item: Omit<StylistItem, "id" | "laundry" | "colors"> & { color: Color };
  occasions: OccasionKey[];
  climate?: (keyof Climate)[];
  frames?: Frame[];
  /** Indian-wear staple: suggested only when Indian wear is on. */
  indian?: boolean;
  /** Owned pieces matching this mean the staple is already covered. */
  owns: { groups?: CategoryGroup[]; re: RegExp; families?: string[] };
};

const A = (a: Archetype) => a;
export const ARCHETYPES: readonly Archetype[] = [
  A({ key: "white-sneakers", label: "White sneakers", pitch: "Clean white sneakers go with every casual base you own.", item: { name: "White leather sneakers", categoryGroup: "footwear", category: "sneakers", warmth: 2, formality: 2, fabric: "leather", color: { name: "white", hex: "#F5F3EE" } }, occasions: ["casual", "date", "travel"], owns: { groups: ["footwear"], re: /sneaker|trainer/i, families: ["white"] } }),
  A({ key: "navy-blazer", label: "Navy blazer", pitch: "A navy blazer turns tees and jeans into office and dinner looks.", item: { name: "Navy blazer", categoryGroup: "outerwear", category: "blazer", warmth: 3, formality: 4, fabric: "wool", color: { name: "navy", hex: "#1F2A44" } }, occasions: ["office", "date", "party", "formal"], owns: { groups: ["outerwear"], re: /blazer|sport ?coat/i, families: ["navy", "blue", "black", "grey"] } }),
  A({ key: "white-shirt", label: "White oxford shirt", pitch: "The white shirt pairs with every trouser, jean and suit you have.", item: { name: "White oxford shirt", categoryGroup: "top", category: "shirt", subcategory: "oxford", warmth: 2, formality: 3, fabric: "cotton", color: { name: "white", hex: "#F7F5F0" } }, occasions: ["office", "date", "casual"], owns: { groups: ["top"], re: /shirt|oxford|blouse/i, families: ["white"] } }),
  A({ key: "dark-jeans", label: "Dark indigo jeans", pitch: "Dark denim anchors casual looks and dresses up with a blazer.", item: { name: "Dark indigo jeans", categoryGroup: "bottom", category: "jeans", warmth: 3, formality: 2, fabric: "denim", color: { name: "indigo", hex: "#22304D" } }, occasions: ["casual", "date", "travel"], owns: { groups: ["bottom"], re: /jean|denim/i } }),
  A({ key: "charcoal-trousers", label: "Charcoal trousers", pitch: "Tailored charcoal trousers carry office, dinners and formal evenings.", item: { name: "Charcoal wool trousers", categoryGroup: "bottom", category: "trousers", warmth: 3, formality: 4, fabric: "wool", color: { name: "charcoal", hex: "#3A3B3E" } }, occasions: ["office", "formal", "party"], owns: { groups: ["bottom"], re: /trouser|slack|chino|pant/i, families: ["grey", "black", "navy"] } }),
  A({ key: "white-tee", label: "White tee", pitch: "A plain white tee is the base layer for half your casual week.", item: { name: "White crew tee", categoryGroup: "top", category: "t-shirt", warmth: 1, formality: 1, fabric: "cotton", color: { name: "white", hex: "#F8F7F3" } }, occasions: ["casual", "travel", "lounge"], owns: { groups: ["top"], re: /t-?shirt|\btee\b/i, families: ["white", "grey"] } }),
  A({ key: "brown-loafers", label: "Brown leather loafers", pitch: "Brown loafers bridge smart-casual and office in one pair.", item: { name: "Brown leather loafers", categoryGroup: "footwear", category: "loafers", warmth: 2, formality: 4, fabric: "leather", color: { name: "brown", hex: "#5A3A22" } }, occasions: ["office", "date", "formal", "party"], owns: { groups: ["footwear"], re: /loafer|oxford|derby|brogue|monk/i } }),
  A({ key: "black-boots", label: "Black chelsea boots", pitch: "Chelsea boots handle cold days without giving up polish.", item: { name: "Black chelsea boots", categoryGroup: "footwear", category: "chelsea boots", warmth: 4, formality: 3, fabric: "leather", color: { name: "black", hex: "#16161A" } }, occasions: ["casual", "date", "office"], climate: ["cold"], owns: { groups: ["footwear"], re: /boot/i } }),
  A({ key: "winter-coat", label: "Insulated winter coat", pitch: "A warm parka gets you through January without a second thought.", item: { name: "Black down parka", categoryGroup: "outerwear", category: "parka", warmth: 5, formality: 2, fabric: "nylon, down fill", color: { name: "black", hex: "#1A1B1E" } }, occasions: ["casual", "office", "travel"], climate: ["cold"], owns: { groups: ["outerwear"], re: /parka|puffer|down|insulated|winter coat/i } }),
  A({ key: "winter-boots", label: "Waterproof winter boots", pitch: "Insulated boots handle snow and salt on the walk to work.", item: { name: "Brown waterproof winter boots", categoryGroup: "footwear", category: "winter boots", warmth: 5, formality: 2, fabric: "leather", color: { name: "brown", hex: "#4E3626" } }, occasions: ["casual", "travel", "office"], climate: ["cold"], owns: { groups: ["footwear"], re: /winter boot|snow boot|insulated|duck boot/i } }),
  A({ key: "merino-knit", label: "Merino crew knit", pitch: "A fine merino knit layers over shirts and under coats all winter.", item: { name: "Grey merino crew knit", categoryGroup: "top", category: "sweater", subcategory: "merino", warmth: 3, formality: 3, fabric: "merino wool", color: { name: "grey", hex: "#7D7F83" } }, occasions: ["office", "casual", "date"], climate: ["cold"], owns: { groups: ["top"], re: /sweater|knit|jumper|pullover|turtleneck|rollneck|cardigan/i } }),
  A({ indian: true, key: "festive-kurta-set", label: "Silk kurta set", pitch: "A kurta set covers Diwali, pujas and wedding functions.", item: { name: "Silk kurta set", categoryGroup: "ethnic_set", category: "kurta set", warmth: 2, formality: 4, fabric: "silk", occasions: ["celebration", "wedding"], color: { name: "maroon", hex: "#7A1F2B" } }, occasions: ["celebration", "wedding"], owns: { groups: ["ethnic_set"], re: /./ } }),
  A({ indian: true, key: "white-kurta", label: "White cotton kurta", pitch: "A white kurta works with churidar or jeans, from pujas to Fridays.", item: { name: "White cotton kurta", categoryGroup: "ethnic_top", category: "kurta", warmth: 2, formality: 3, fabric: "cotton", occasions: ["celebration", "casual"], color: { name: "white", hex: "#F6F3EA" } }, occasions: ["celebration", "casual", "office"], owns: { groups: ["ethnic_top"], re: /kurta|kurti/i, families: ["white", "beige"] } }),
  A({ indian: true, key: "juttis", label: "Embroidered juttis", pitch: "Juttis go with every ethnic look you own, and the ones you'll buy.", item: { name: "Embroidered juttis", categoryGroup: "footwear", category: "juttis", warmth: 2, formality: 4, occasions: ["celebration", "wedding"], color: { name: "gold", hex: "#B08D57" } }, occasions: ["celebration", "wedding"], owns: { groups: ["footwear"], re: /jutti|mojari|kolhapuri|nagra/i } }),
  A({ indian: true, key: "silk-saree", label: "Silk saree", pitch: "A silk saree is a full occasion look on its own.", item: { name: "Emerald silk saree", categoryGroup: "drape", category: "saree", warmth: 2, formality: 5, fabric: "silk", occasions: ["celebration", "wedding"], color: { name: "emerald", hex: "#0F6B4F" } }, occasions: ["celebration", "wedding"], frames: ["feminine"], owns: { groups: ["drape"], re: /saree|sari/i } }),
  A({ key: "rain-shoes", label: "Rain-friendly shoes", pitch: "Waterproof shoes keep slushy, wet days on rotation.", item: { name: "Waterproof leather boots", categoryGroup: "footwear", category: "waterproof boots", warmth: 3, formality: 2, fabric: "rubber", color: { name: "black", hex: "#1B1B1D" } }, occasions: ["casual", "travel", "office"], climate: ["rainy"], owns: { groups: ["footwear"], re: /rain|waterproof|gum ?boot|wellington|rubber|duck boot/i } }),
  A({ key: "trench", label: "Beige trench coat", pitch: "A trench coat covers drizzle and transitional days over anything.", item: { name: "Beige trench coat", categoryGroup: "outerwear", category: "trench coat", warmth: 3, formality: 3, fabric: "cotton gabardine", color: { name: "beige", hex: "#C8B08A" } }, occasions: ["office", "casual", "date"], climate: ["rainy", "cold"], owns: { groups: ["outerwear"], re: /trench|raincoat|\bmac\b/i } }),
  A({ key: "overcoat", label: "Wool overcoat", pitch: "A wool overcoat keeps winter looks warm and presentable.", item: { name: "Camel wool overcoat", categoryGroup: "outerwear", category: "overcoat", warmth: 5, formality: 4, fabric: "wool", color: { name: "camel", hex: "#B08454" } }, occasions: ["office", "date", "formal"], climate: ["cold"], owns: { groups: ["outerwear"], re: /overcoat|wool coat|peacoat|parka|puffer|topcoat/i } }),
  A({ key: "black-dress", label: "Black midi dress", pitch: "A black midi dress handles dates, parties and dinners solo.", item: { name: "Black midi dress", categoryGroup: "one_piece", category: "dress", warmth: 2, formality: 3, color: { name: "black", hex: "#141416" } }, occasions: ["date", "party", "office"], frames: ["feminine"], owns: { groups: ["one_piece"], re: /dress/i, families: ["black"] } }),
];

export function archetypeItem(a: Archetype): StylistItem {
  const { color, ...rest } = a.item;
  return { ...rest, id: `gap:${a.key}`, colors: [color], laundry: "clean", occasions: rest.occasions ?? a.occasions };
}

export function ownsArchetype(a: Archetype, owned: readonly StylistItem[]): boolean {
  return owned.some((it) => {
    if (a.owns.groups && !a.owns.groups.includes(it.categoryGroup)) return false;
    if (!a.owns.re.test(`${it.category} ${it.subcategory ?? ""} ${it.name}`)) return false;
    if (!a.owns.families) return true;
    return it.colors.some((c) => {
      const f = colorFamily(c.hex);
      return f != null && a.owns.families!.includes(f);
    });
  });
}

export type GapSuggestion = {
  key: string;
  label: string;
  pitch: string;
  looks: number;
  relevance: number;
  score: number;
  byOccasion: Unlock["byOccasion"];
  /** Owned item ids in one example look (excluding the hypothetical piece). */
  exampleWith: string[];
  categoryGroup: CategoryGroup;
  color: Color;
};

export function archetypeGaps(
  owned: readonly StylistItem[],
  opts: GapOptions & { climate?: Partial<Climate>; frame?: Frame; limit?: number } = {},
): GapSuggestion[] {
  const weights = occasionWeights(owned);
  const totalW = [...weights.values()].reduce((a, b) => a + b, 0) || 1;
  const frame = opts.frame ?? "neutral";
  const indian = opts.indianWear ?? false;
  const eligible = ARCHETYPES.filter((a) => (indian || !a.indian) && (!a.frames || a.frames.includes(frame)) && !ownsArchetype(a, owned));
  if (!eligible.length) return [];
  const occasions = topOccasions(weights, eligible.flatMap((a) => a.occasions), MAX_OCCASIONS);
  const pools = buildPools(owned, occasions, indian);
  const out: GapSuggestion[] = [];
  for (const a of eligible) {
    const own = new Set(topOccasions(weights, a.occasions));
    const u = unlocksFor(archetypeItem(a), pools.filter((p) => own.has(p.key)), opts);
    if (!u.count) continue;
    const share = a.occasions.reduce((s, o) => s + (weights.get(o) ?? 0), 0) / totalW;
    const climateBonus = (a.climate ?? []).reduce((s, c) => s + (opts.climate?.[c] ? 0.35 : 0), 0);
    const climatePenalty = a.climate?.length && !a.climate.some((c) => opts.climate?.[c]) ? 0.4 : 0;
    const relevance = Math.max(0.1, 0.6 + share + climateBonus - climatePenalty);
    out.push({
      key: a.key,
      label: a.label,
      pitch: a.pitch,
      looks: u.count,
      relevance: Math.round(relevance * 100) / 100,
      score: Math.round(u.count * relevance * 100) / 100,
      byOccasion: u.byOccasion,
      exampleWith: (u.example ?? []).filter((id) => !id.startsWith("gap:")),
      categoryGroup: a.item.categoryGroup,
      color: a.item.color,
    });
  }
  out.sort((x, y) => y.score - x.score || x.key.localeCompare(y.key));
  return out.slice(0, opts.limit ?? 6);
}
