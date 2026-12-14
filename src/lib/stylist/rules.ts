/**
 * Stylist rules engine — pure and deterministic (SPEC §8.1).
 *
 *  - Item filters: laundry clean, rested (cooldown), weather/warmth, rain, occasion formality,
 *    seen-by memory (not worn in front of today's attendees in the last 45 days).
 *  - Look validity: one complete base + footwear, outerwear when cold, bounded accessories,
 *    no duplicate slots.
 *
 * No I/O, no Date.now(): everything that varies is a parameter, so tests are exact.
 */
import type { CategoryGroup } from "../db/schema";
import { isIndianPiece } from "../wardrobe/indian-wear";
import type {
  CooldownOverrides,
  StylistContext,
  StylistItem,
  Weather,
  WearRecord,
} from "./types";

// ───────────────────────── occasions ─────────────────────────

export const OCCASION_KEYS = [
  "office",
  "casual",
  "date",
  "party",
  "celebration",
  "wedding",
  "gym",
  "travel",
  "formal",
  "lounge",
] as const;
export type OccasionKey = (typeof OCCASION_KEYS)[number];

/**
 * Old or alternative keys that map straight to a rule. `festive` was renamed to `celebration`;
 * looks, calendar events and items saved before the rename still say "festive".
 */
export const OCCASION_ALIASES: Readonly<Record<string, OccasionKey>> = {
  festive: "celebration",
  festival: "celebration",
  work: "office",
  puja: "celebration",
};

export type OccasionRule = {
  key: OccasionKey;
  label: string;
  /** Inclusive formality band for clothing (base + outerwear). */
  formality: [number, number];
  /** Formality target the composer aims at (Safe sits here, Elevated a notch above). */
  target: number;
  /** Category groups allowed to form the base of a look. */
  baseGroups: readonly CategoryGroup[];
  /**
   * Western (non-ethnic) base items are only allowed when their formality is at least this.
   * Used by wedding/formal: Indian occasion wear (when included) or *formal* Western.
   */
  westernMinFormality?: number;
};

const WESTERN_BASE: readonly CategoryGroup[] = ["top", "bottom", "one_piece"];
const ETHNIC_BASE: readonly CategoryGroup[] = ["ethnic_top", "ethnic_bottom", "ethnic_set", "drape"];
const ALL_BASE: readonly CategoryGroup[] = [...WESTERN_BASE, ...ETHNIC_BASE];

export const OCCASIONS: Record<OccasionKey, OccasionRule> = {
  office: { key: "office", label: "Office", formality: [3, 4], target: 3.5, baseGroups: ALL_BASE },
  casual: { key: "casual", label: "Casual", formality: [1, 3], target: 2, baseGroups: [...ALL_BASE, "activewear"] },
  date: { key: "date", label: "Date", formality: [2, 4], target: 3, baseGroups: ALL_BASE },
  party: { key: "party", label: "Party", formality: [3, 5], target: 3.5, baseGroups: ALL_BASE },
  celebration: { key: "celebration", label: "Celebration", formality: [3, 5], target: 4, baseGroups: ALL_BASE },
  wedding: { key: "wedding", label: "Wedding", formality: [4, 5], target: 4.5, baseGroups: ALL_BASE, westernMinFormality: 4 },
  gym: { key: "gym", label: "Gym", formality: [1, 2], target: 1, baseGroups: ["activewear", "top", "bottom"] },
  travel: { key: "travel", label: "Travel", formality: [1, 3], target: 2, baseGroups: [...ALL_BASE, "activewear"] },
  formal: { key: "formal", label: "Formal", formality: [4, 5], target: 4.5, baseGroups: ALL_BASE, westernMinFormality: 4 },
  lounge: { key: "lounge", label: "Lounge", formality: [1, 2], target: 1, baseGroups: [...ALL_BASE, "activewear"] },
};

const OCCASION_KEYWORDS: [RegExp, OccasionKey][] = [
  [/wedding|sangeet|mehndi|mehendi|haldi|reception|baraat|shaadi|nikah/i, "wedding"],
  [/diwali|holi|eid|navratri|garba|puja|pooja|festival|festive|rakhi|onam|pongal|lohri|karva|celebrat|christmas|hanukkah|new year|graduation|engagement/i, "celebration"],
  [/gym|workout|run|yoga|hike|sport|training|pilates|tennis|cricket|football/i, "gym"],
  [/black.?tie|gala|formal|ceremony|award|opera/i, "formal"],
  [/office|work|meeting|interview|conference|client|presentation|business/i, "office"],
  [/date|dinner|anniversary|romantic/i, "date"],
  [/party|club|cocktail|night ?out|birthday|drinks|concert/i, "party"],
  [/travel|flight|airport|trip|road ?trip|train/i, "travel"],
  [/lounge|home|wfh|chill|sleep|relax/i, "lounge"],
  [/casual|brunch|errand|weekend|coffee|market|movie|shopping|park|picnic/i, "casual"],
];

/** Map any occasion string (chip key or free text) to a known rule. Unknown → casual. */
export function normalizeOccasion(occasion: string): OccasionKey {
  const o = occasion.trim().toLowerCase();
  if ((OCCASION_KEYS as readonly string[]).includes(o)) return o as OccasionKey;
  if (OCCASION_ALIASES[o]) return OCCASION_ALIASES[o];
  for (const [re, key] of OCCASION_KEYWORDS) if (re.test(o)) return key;
  return "casual";
}

export function occasionRule(occasion: string): OccasionRule {
  return OCCASIONS[normalizeOccasion(occasion)];
}

// ───────────────────────── slots ─────────────────────────

export type Slot = "top" | "bottom" | "full" | "layer" | "outerwear" | "footwear" | "accessory";

const ACCESSORY_GROUPS: ReadonlySet<CategoryGroup> = new Set(["accessory", "jewellery", "watch", "bag"]);
const SAREE_RE = /saree|sari\b|sari$/i;
const ACTIVE_BOTTOM_RE = /legging|jogger|short|pant|trouser|track ?pant|tights|skort|bottom/i;
const ACTIVE_FULL_RE = /tracksuit|jumpsuit|unitard|bodysuit|set\b/i;

const text = (i: Pick<StylistItem, "category" | "subcategory" | "name">) =>
  `${i.category} ${i.subcategory ?? ""} ${i.name}`;

export function isSareeDrape(item: StylistItem): boolean {
  return item.categoryGroup === "drape" && SAREE_RE.test(text(item));
}

export function slotOf(item: StylistItem): Slot {
  switch (item.categoryGroup) {
    case "top":
    case "ethnic_top":
      return "top";
    case "bottom":
    case "ethnic_bottom":
      return "bottom";
    case "one_piece":
    case "ethnic_set":
      return "full";
    case "drape":
      return isSareeDrape(item) ? "full" : "layer";
    case "outerwear":
      return "outerwear";
    case "footwear":
      return "footwear";
    case "activewear":
      if (ACTIVE_FULL_RE.test(text(item))) return "full";
      return ACTIVE_BOTTOM_RE.test(text(item)) ? "bottom" : "top";
    default:
      return "accessory"; // accessory, jewellery, watch, bag
  }
}

export const isAccessory = (item: StylistItem) => ACCESSORY_GROUPS.has(item.categoryGroup);
const isEthnic = (item: StylistItem) => (ETHNIC_BASE as readonly string[]).includes(item.categoryGroup);

/** False only when the context says Indian wear is off (undefined = include everything, e.g. legacy callers). */
export const indianWearAllowed = (ctx: Pick<StylistContext, "indianWear">) => ctx.indianWear !== false;

// ───────────────────────── dates ─────────────────────────

const DAY_MS = 86_400_000;

/** Local YYYY-MM-DD for an epoch-ms timestamp. */
export function toLocalDate(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Whole days from `from` to `to` (both YYYY-MM-DD). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

// ───────────────────────── cooldown ─────────────────────────

export const DEFAULT_COOLDOWN: Record<CategoryGroup, number> = {
  top: 4,
  ethnic_top: 4,
  one_piece: 4,
  ethnic_set: 4,
  drape: 4,
  activewear: 1,
  bottom: 2,
  ethnic_bottom: 2,
  outerwear: 0,
  footwear: 0,
  accessory: 0,
  jewellery: 0,
  watch: 0,
  bag: 0,
};
export const FESTIVE_COOLDOWN = 30;

/** Festive = formality 5 or tagged wedding/celebration (legacy "festive"). Applies to garments, not shoes/accessories. */
export function isFestiveGarment(item: StylistItem): boolean {
  if (item.categoryGroup === "footwear" || isAccessory(item)) return false;
  if (item.formality >= 5) return true;
  return (item.occasions ?? []).some((o) => /wedding|festive|celebration/i.test(o));
}

/** Precedence: per-item override → festive (30) → user per-group override → group default. */
export function cooldownDaysFor(item: StylistItem, overrides?: CooldownOverrides): number {
  if (item.cooldownDays != null) return Math.max(0, item.cooldownDays);
  if (isFestiveGarment(item)) return FESTIVE_COOLDOWN;
  const o = overrides?.[item.categoryGroup];
  if (o != null) return Math.max(0, o);
  return DEFAULT_COOLDOWN[item.categoryGroup] ?? 0;
}

/** Most recent local date the item was worn, from `wornAt` and the wear log. */
export function lastWornOn(item: StylistItem, wears: readonly WearRecord[]): string | null {
  let last: string | null = item.wornAt != null ? toLocalDate(item.wornAt) : null;
  for (const w of wears) {
    if (w.itemIds.includes(item.id) && (last == null || w.wornOn > last)) last = w.wornOn;
  }
  return last;
}

export function isRested(
  item: StylistItem,
  date: string,
  wears: readonly WearRecord[],
  overrides?: CooldownOverrides,
): boolean {
  const cd = cooldownDaysFor(item, overrides);
  if (cd <= 0) return true;
  const last = lastWornOn(item, wears);
  if (!last) return true;
  return daysBetween(last, date) >= cd;
}

// ───────────────────────── weather ─────────────────────────

export type TempBand = "hot" | "warm" | "mild" | "cool" | "cold" | "freezing";

export function tempBand(feelsLikeC: number): TempBand {
  if (feelsLikeC >= 28) return "hot";
  if (feelsLikeC >= 22) return "warm";
  if (feelsLikeC >= 15) return "mild";
  if (feelsLikeC >= 8) return "cool";
  if (feelsLikeC >= 0) return "cold";
  return "freezing";
}

/** Allowed warmth (inclusive) for base garments, and for outerwear (null = no outerwear). */
export const WARMTH_BANDS: Record<TempBand, { base: [number, number]; outer: [number, number] | null }> = {
  hot: { base: [1, 2], outer: null },
  warm: { base: [1, 3], outer: [1, 2] },
  mild: { base: [1, 4], outer: [1, 3] },
  cool: { base: [2, 5], outer: [2, 5] },
  cold: { base: [2, 5], outer: [3, 5] },
  freezing: { base: [3, 5], outer: [4, 5] },
};

/** Feels-like below which a look must include outerwear (when the wardrobe can supply it). */
export const OUTERWEAR_REQUIRED_BELOW_C = 12;
/** Open shoes are excluded below this feels-like temperature. */
export const OPEN_SHOES_MIN_C = 14;

// WMO codes: drizzle 51–57, rain 61–67, snow 71–77, showers 80–86, thunder 95–99.
export function isWetCode(code: number): boolean {
  return (code >= 51 && code <= 67) || (code >= 71 && code <= 77) || (code >= 80 && code <= 86) || code >= 95;
}
export function isRainy(w: Weather): boolean {
  return w.precipitationProb >= 50 || isWetCode(w.code);
}

const OPEN_SHOE_RE = /sandal|slide|flip.?flop|chappal|kolhapuri|thong|espadrille|mule|peep.?toe|slipper/i;
const SUEDE_RE = /suede|nubuck/i;
const DELICATE_RE = /silk|velvet|satin|chiffon|organza|tissue|georgette|tulle|brocade|suede|nubuck/i;

export const isOpenShoe = (i: StylistItem) => i.categoryGroup === "footwear" && OPEN_SHOE_RE.test(text(i));
export const isSuede = (i: StylistItem) => SUEDE_RE.test(`${i.fabric ?? ""} ${text(i)}`);
export const isDelicate = (i: StylistItem) => DELICATE_RE.test(`${i.fabric ?? ""} ${i.subcategory ?? ""}`);

// ───────────────────────── item filter ─────────────────────────

const GYM_RE = /t-?shirt|\btee\b|tank|vest|shorts|jogger|sweatpant|track|hoodie|legging|sports? bra/i;
/** Gym base pieces: activewear, anything tagged gym, or plainly sporty tees/shorts/joggers. */
export function isGymWear(item: StylistItem): boolean {
  if (item.categoryGroup === "activewear") return true;
  if ((item.occasions ?? []).some((o) => /gym|sport|workout/i.test(o))) return true;
  return GYM_RE.test(text(item));
}

export type RejectReason =
  | "not_clean"
  | "cooldown"
  | "too_warm"
  | "too_light"
  | "no_outerwear_needed"
  | "rain_unsafe"
  | "open_shoes_cold"
  | "formality"
  | "occasion_group"
  | "indian_wear_off"
  | "seen_by";

export type FilterOptions = {
  wears?: readonly WearRecord[];
  cooldownOverrides?: CooldownOverrides;
  /** Seen-by memory window in days (default SEEN_BY_DAYS). */
  seenByDays?: number;
  /**
   * "strict": seen-by items are always excluded.
   * "auto" (default): excluded, unless that leaves no complete look — then they are re-admitted
   * (small wardrobes) and reported in `FilterResult.seenByRelaxed` so composers can down-rank them.
   */
  seenBy?: "strict" | "auto";
};

/** Every reason an item is unsuitable for this context (empty = suitable). */
export function rejectReasons(item: StylistItem, ctx: StylistContext, opts: FilterOptions = {}): RejectReason[] {
  const reasons: RejectReason[] = [];
  if (!indianWearAllowed(ctx) && isIndianPiece(item)) reasons.push("indian_wear_off");
  if (item.laundry !== "clean") reasons.push("not_clean");
  if (!isRested(item, ctx.date, opts.wears ?? [], opts.cooldownOverrides)) reasons.push("cooldown");

  const slot = slotOf(item);
  const w = ctx.weather;
  if (w) {
    const band = WARMTH_BANDS[tempBand(w.feelsLikeC)];
    if (slot === "top" || slot === "bottom" || slot === "full") {
      if (item.warmth > band.base[1]) reasons.push("too_warm");
      // Only tops/fulls must be warm enough; a light bottom under a coat is fine above freezing.
      if (item.warmth < band.base[0] && (slot !== "bottom" || tempBand(w.feelsLikeC) === "freezing")) {
        reasons.push("too_light");
      }
    } else if (slot === "outerwear") {
      if (!band.outer) reasons.push("no_outerwear_needed");
      else if (item.warmth > band.outer[1]) reasons.push("too_warm");
      else if (item.warmth < band.outer[0]) reasons.push("too_light");
    }
    if (isRainy(w)) {
      const sensitive = slot === "footwear" || slot === "outerwear" || isAccessory(item);
      if (isSuede(item) || (sensitive && isDelicate(item)) || isOpenShoe(item)) reasons.push("rain_unsafe");
    }
    if (isOpenShoe(item) && w.feelsLikeC < OPEN_SHOES_MIN_C && !reasons.includes("rain_unsafe")) {
      reasons.push("open_shoes_cold");
    }
  }

  const rule = occasionRule(ctx.occasion);
  const [lo, hi] = rule.formality;
  if (slot === "top" || slot === "bottom" || slot === "full") {
    if (!rule.baseGroups.includes(item.categoryGroup)) reasons.push("occasion_group");
    else if (rule.key === "gym" && !isGymWear(item)) reasons.push("occasion_group");
    else if (item.formality < lo || item.formality > hi) reasons.push("formality");
    else if (rule.westernMinFormality != null && !isEthnic(item) && item.formality < rule.westernMinFormality) {
      reasons.push("formality");
    }
  } else if (slot === "outerwear" || slot === "layer") {
    if (item.formality < lo - 1 || item.formality > hi + 1) reasons.push("formality");
    const cold = w != null && w.feelsLikeC < OUTERWEAR_REQUIRED_BELOW_C;
    if (rule.key === "gym" && !cold && !isGymWear(item)) reasons.push("occasion_group");
  } else if (slot === "footwear") {
    if (item.formality < lo - 1 || item.formality > hi + 1) reasons.push("formality");
    if (rule.key === "gym" && !/sneaker|trainer|running|shoe|sport/i.test(text(item))) reasons.push("occasion_group");
  } else {
    // Accessories are forgiving: a watch works almost anywhere. Keep statement pieces out of the gym.
    if (rule.key === "gym" && item.categoryGroup !== "watch" && item.categoryGroup !== "bag") reasons.push("occasion_group");
    if (item.formality > hi + 2 || item.formality < lo - 2) reasons.push("formality");
  }

  if (!passesSeenBy(item, ctx, opts)) reasons.push("seen_by");
  return reasons;
}

// ───────────────────────── seen-by memory ─────────────────────────

/** Default seen-by window: don't repeat a garment in front of the same people within this many days. */
export const SEEN_BY_DAYS = 45;

/** Canonical form for comparing attendee names/emails ("  Priya  Shah " → "priya shah"). */
export function normalizeAttendee(name: string): string {
  return name.trim().toLowerCase().replace(/^mailto:/, "").replace(/\s+/g, " ");
}

/**
 * Shoes, watches, bags and jewellery are routinely repeated and rarely remembered —
 * seen-by memory only applies to garments (tops, bottoms, one-pieces, drapes, outerwear).
 */
export function seenByExempt(item: StylistItem): boolean {
  return item.categoryGroup === "footwear" || isAccessory(item);
}

/**
 * The attendees (normalised) who saw this item in the `days` before `ctx.date`.
 * Wears on/after ctx.date are ignored (only the past counts). Empty = fine to wear.
 */
export function seenByConflicts(
  item: StylistItem,
  ctx: StylistContext,
  wears: readonly WearRecord[],
  days: number = SEEN_BY_DAYS,
): string[] {
  if (!ctx.attendees?.length || seenByExempt(item)) return [];
  const today = new Set(ctx.attendees.map(normalizeAttendee).filter(Boolean));
  if (!today.size) return [];
  const hits = new Set<string>();
  for (const w of wears) {
    if (!w.attendees?.length || !w.itemIds.includes(item.id)) continue;
    const ago = daysBetween(w.wornOn, ctx.date);
    if (ago <= 0 || ago > days) continue;
    for (const a of w.attendees) {
      const n = normalizeAttendee(a);
      if (today.has(n)) hits.add(n);
    }
  }
  return [...hits];
}

/** Seen-by memory (SPEC §8.1): false when someone attending today saw this garment recently. */
export function passesSeenBy(item: StylistItem, ctx: StylistContext, opts: FilterOptions = {}): boolean {
  return seenByConflicts(item, ctx, opts.wears ?? [], opts.seenByDays ?? SEEN_BY_DAYS).length === 0;
}

export type FilterResult<T extends StylistItem> = {
  candidates: T[];
  rejected: { item: T; reasons: RejectReason[] }[];
  /**
   * Ids of seen-by items that were re-admitted because the wardrobe couldn't make a look without them
   * ("auto" mode). Composers should treat these as heavily penalised repeats.
   */
  seenByRelaxed: string[];
};

export function filterCandidates<T extends StylistItem>(
  items: readonly T[],
  ctx: StylistContext,
  opts: FilterOptions = {},
): FilterResult<T> {
  const candidates: T[] = [];
  const rejected: FilterResult<T>["rejected"] = [];
  for (const item of items) {
    const reasons = rejectReasons(item, ctx, opts);
    if (reasons.length) rejected.push({ item, reasons });
    else candidates.push(item);
  }
  // Small wardrobe: rather than no look at all, allow repeats in front of the same people.
  const seenByOnly = rejected.filter((r) => r.reasons.length === 1 && r.reasons[0] === "seen_by");
  if ((opts.seenBy ?? "auto") === "auto" && seenByOnly.length && !canComposeLook(candidates)) {
    const relaxed = [...candidates, ...seenByOnly.map((r) => r.item)];
    if (canComposeLook(relaxed)) {
      const back = new Set(seenByOnly.map((r) => r.item.id));
      return {
        candidates: items.filter((i) => back.has(i.id) || candidates.includes(i)),
        rejected: rejected.filter((r) => !back.has(r.item.id)),
        seenByRelaxed: [...back],
      };
    }
  }
  return { candidates, rejected, seenByRelaxed: [] };
}

// ───────────────────────── look validity ─────────────────────────

export const MAX_ACCESSORIES = 3;

export type ValidityOptions = {
  /** Require outerwear below OUTERWEAR_REQUIRED_BELOW_C. Pass false when the wardrobe has none to offer. */
  requireOuterwear?: boolean;
  maxAccessories?: number;
};

export type LookError =
  | { code: "unknown_item"; itemId: string }
  | { code: "duplicate_item"; itemId: string }
  | { code: "no_base" }
  | { code: "mixed_base" }
  | { code: "duplicate_slot"; slot: Slot }
  | { code: "no_footwear" }
  | { code: "needs_outerwear" }
  | { code: "too_many_accessories" };

export type LookValidity = { valid: boolean; errors: LookError[] };

export function needsOuterwear(ctx: StylistContext): boolean {
  return ctx.weather != null && ctx.weather.feelsLikeC < OUTERWEAR_REQUIRED_BELOW_C;
}

/**
 * Validate a look against the (already filtered) candidate pool.
 * Items not in `pool` are errors — that's how "never show an item that doesn't exist or fails the rules" is enforced.
 */
export function validateLook(
  itemIds: readonly string[],
  pool: ReadonlyMap<string, StylistItem>,
  ctx: StylistContext,
  opts: ValidityOptions = {},
): LookValidity {
  const errors: LookError[] = [];
  const seen = new Set<string>();
  const items: StylistItem[] = [];
  for (const id of itemIds) {
    if (seen.has(id)) {
      errors.push({ code: "duplicate_item", itemId: id });
      continue;
    }
    seen.add(id);
    const it = pool.get(id);
    if (!it) errors.push({ code: "unknown_item", itemId: id });
    else items.push(it);
  }

  const by: Record<Slot, StylistItem[]> = {
    top: [], bottom: [], full: [], layer: [], outerwear: [], footwear: [], accessory: [],
  };
  for (const it of items) by[slotOf(it)].push(it);

  // Base: top+bottom | full (one_piece, ethnic_set, saree). A saree may carry a blouse (top).
  const full = by.full;
  if (full.length > 1) errors.push({ code: "duplicate_slot", slot: "full" });
  if (by.top.length > 1) errors.push({ code: "duplicate_slot", slot: "top" });
  if (by.bottom.length > 1) errors.push({ code: "duplicate_slot", slot: "bottom" });
  if (full.length >= 1) {
    const sareeWithBlouse = full.length === 1 && isSareeDrape(full[0]) && by.top.length <= 1 && by.bottom.length === 0;
    if (!sareeWithBlouse && (by.top.length > 0 || by.bottom.length > 0)) errors.push({ code: "mixed_base" });
  } else if (by.top.length === 0 || by.bottom.length === 0) {
    errors.push({ code: "no_base" });
  }

  if (by.footwear.length === 0) errors.push({ code: "no_footwear" });
  if (by.footwear.length > 1) errors.push({ code: "duplicate_slot", slot: "footwear" });
  if (by.outerwear.length > 1) errors.push({ code: "duplicate_slot", slot: "outerwear" });
  if (by.layer.length > 1) errors.push({ code: "duplicate_slot", slot: "layer" });
  if ((opts.requireOuterwear ?? true) && needsOuterwear(ctx) && by.outerwear.length === 0) {
    errors.push({ code: "needs_outerwear" });
  }

  const acc = by.accessory;
  if (acc.length > (opts.maxAccessories ?? MAX_ACCESSORIES)) errors.push({ code: "too_many_accessories" });
  for (const g of ["watch", "bag"] as const) {
    if (acc.filter((a) => a.categoryGroup === g).length > 1) errors.push({ code: "duplicate_slot", slot: "accessory" });
  }

  return { valid: errors.length === 0, errors };
}

/** Whether a candidate pool can produce at least one valid look (used for the empty state). */
export function canComposeLook(pool: readonly StylistItem[]): boolean {
  const slots = new Set(pool.map(slotOf));
  const hasBase = slots.has("full") || (slots.has("top") && slots.has("bottom"));
  return hasBase && slots.has("footwear");
}
