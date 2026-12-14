/**
 * Your perfume collection, and what to wear or buy next. Pure (no I/O): the scent model, weather and season rules,
 * and how a new bottle would round out the collection.
 *
 *   weatherScent(collection, weather, occasion)  // which of your perfumes suits today
 *   collectionGaps(collection, climate)          // scent families the collection lacks for the coming weather
 *   gapReason(family, collection, climate)       // a pick's bonus and a plain line explaining it
 */

export type ScentFamily = "fresh" | "aquatic" | "aromatic" | "woody" | "spicy" | "gourmand" | "floral" | "leather";
export const SCENT_FAMILIES: readonly ScentFamily[] = ["fresh", "aquatic", "aromatic", "woody", "spicy", "gourmand", "floral", "leather"];
export const FAMILY_LABEL: Record<ScentFamily, string> = {
  fresh: "fresh citrus",
  aquatic: "aquatic",
  aromatic: "aromatic herbal",
  woody: "woody",
  spicy: "warm spicy",
  gourmand: "sweet gourmand",
  floral: "floral",
  leather: "leather and oud",
};

export type Season = "summer" | "monsoon" | "autumn" | "winter" | "spring";

export type FragranceEntry = {
  id: string;
  name: string;
  brand: string | null;
  family: ScentFamily;
  /** Seasons it suits best (from the AI or the family). */
  seasons: Season[];
  /** Day, evening or both. */
  time: "day" | "evening" | "any";
  addedAt: number;
};

/** Families that suit each kind of weather, best first. */
const HOT: ScentFamily[] = ["fresh", "aquatic", "aromatic", "floral"];
const MILD: ScentFamily[] = ["aromatic", "woody", "fresh", "floral", "leather"];
const COLD: ScentFamily[] = ["spicy", "woody", "gourmand", "leather"];
const WET: ScentFamily[] = ["aromatic", "woody", "fresh"];

export const FAMILY_SEASONS: Record<ScentFamily, Season[]> = {
  fresh: ["summer", "spring"],
  aquatic: ["summer", "monsoon"],
  aromatic: ["spring", "monsoon", "autumn"],
  woody: ["autumn", "winter", "monsoon"],
  spicy: ["winter", "autumn"],
  gourmand: ["winter"],
  floral: ["spring", "summer"],
  leather: ["winter", "autumn"],
};

const WORDS: [RegExp, ScentFamily][] = [
  [/\b(oud|leather|tobacco|smok(e|y)|suede)\b/i, "leather"],
  [/\b(vanilla|tonka|caramel|coffee|cacao|chocolate|honey|praline|gourmand|sweet)\b/i, "gourmand"],
  [/\b(amber|spic(e|y)|cinnamon|saffron|pepper|cardamom|oriental|incense|intense|intensely|noir|night|elixir)\b/i, "spicy"],
  [/\b(aqua|aquatic|marine|ocean|sea|blue|bleu|water|breeze|cool)\b/i, "aquatic"],
  [/\b(citrus|lemon|bergamot|lime|orange|grapefruit|neroli|fresh|sport|energ)/i, "fresh"],
  [/\b(lavender|sage|mint|rosemary|basil|vetiver|fougere|fougère|herb|green|tea)\b/i, "aromatic"],
  [/\b(rose|jasmine|iris|floral|flower|blossom|lily|peony|violet)\b/i, "floral"],
  [/\b(wood|woody|cedar|sandal|sandalwood|patchouli|musk|forest|earth)/i, "woody"],
];

/** A best guess from the name alone (the AI does better; this is the fallback). */
export function guessFamily(text: string): ScentFamily | null {
  for (const [re, f] of WORDS) if (re.test(text)) return f;
  return null;
}

/** The season at a place and date. The Indian subcontinent gets its own (summer Mar–Jun, monsoon Jul–Sep); southern latitudes flip. */
export function seasonFor(date: Date, place: { lat: number; lon: number } | null): Season {
  const m = date.getMonth(); // 0 = Jan
  if (place && place.lat > 6 && place.lat < 36 && place.lon > 68 && place.lon < 98) {
    if (m >= 2 && m <= 5) return "summer";
    if (m >= 6 && m <= 8) return "monsoon";
    if (m === 9 || m === 10) return "autumn";
    return "winter";
  }
  const north = !place || place.lat >= 0;
  const k = north ? m : (m + 6) % 12;
  if (k === 11 || k <= 1) return "winter";
  if (k <= 4) return "spring";
  if (k <= 7) return "summer";
  return "autumn";
}

export type Climate = { feelsC: number; rainy: boolean; season: Season };

/** The weather to dress for, as a climate: the coming days' typical feels-like and whether it's wet. */
export function climateFrom(days: { minC: number; maxC: number; precipitationProb: number }[], season: Season): Climate {
  if (!days.length) return { feelsC: season === "winter" ? 10 : season === "summer" ? 30 : 22, rainy: season === "monsoon", season };
  const mean = days.reduce((s, d) => s + (d.minC + d.maxC) / 2, 0) / days.length;
  const wet = days.filter((d) => d.precipitationProb >= 50).length >= Math.ceil(days.length / 2);
  return { feelsC: mean, rainy: wet || season === "monsoon", season };
}

/** Families that suit this climate, best first. */
export function suitedFamilies(c: Climate): ScentFamily[] {
  const base = c.feelsC >= 26 ? HOT : c.feelsC <= 14 ? COLD : MILD;
  return c.rainy ? [...new Set([...WET, ...base])] : base;
}

const EVENING = /\b(date|party|celebration|wedding|night|dinner)\b/i;

/**
 * Which of your perfumes to wear today: suited to the weather first, then to the occasion (evening events lean
 * warmer and richer), then the season. Null when the collection is empty.
 */
export function weatherScent(collection: readonly FragranceEntry[], c: Climate, occasion: string): { entry: FragranceEntry; why: string } | null {
  if (!collection.length) return null;
  const suited = suitedFamilies(c);
  const evening = EVENING.test(occasion);
  const gym = /\bgym|sport|workout\b/i.test(occasion);
  let best: { entry: FragranceEntry; score: number } | null = null;
  for (const e of collection) {
    const rank = suited.indexOf(e.family);
    let score = rank < 0 ? 0 : 10 - rank * 2;
    if (e.seasons.includes(c.season)) score += 3;
    if (evening && (e.time === "evening" || ["spicy", "leather", "gourmand", "woody"].includes(e.family))) score += 3;
    if (!evening && e.time === "evening" && c.feelsC >= 24) score -= 3;
    if (gym && ["fresh", "aquatic"].includes(e.family)) score += 4;
    if (!best || score > best.score) best = { entry: e, score };
  }
  const e = best!.entry;
  const temp = `${Math.round(c.feelsC)}°C`;
  const why =
    c.feelsC >= 26
      ? `${cap(FAMILY_LABEL[e.family])} stays light at ${temp}${c.rainy ? " and in the humidity" : ""}.`
      : c.feelsC <= 14
        ? `${cap(FAMILY_LABEL[e.family])} carries well in the cold (${temp}).`
        : `${cap(FAMILY_LABEL[e.family])} suits a mild ${temp}${evening ? " evening" : " day"}.`;
  return { entry: e, why };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Scent families that suit the coming weather and season but aren't in the collection yet, best first. */
export function collectionGaps(collection: readonly FragranceEntry[], c: Climate): ScentFamily[] {
  const have = new Set(collection.map((e) => e.family));
  const wanted = [...suitedFamilies(c), ...SCENT_FAMILIES.filter((f) => FAMILY_SEASONS[f].includes(c.season))];
  return [...new Set(wanted)].filter((f) => !have.has(f));
}

/**
 * How much a perfume of `family` would add to the collection now (0–1), and a plain reason. A family the collection
 * lacks that suits the coming weather scores highest; one it already has twice scores low.
 */
export function gapReason(family: ScentFamily | null, collection: readonly FragranceEntry[], c: Climate): { bonus: number; reason: string | null } {
  if (!family) return { bonus: 0.3, reason: null };
  const count = collection.filter((e) => e.family === family).length;
  const suited = suitedFamilies(c).includes(family);
  const label = FAMILY_LABEL[family];
  const a = /^[aeiou]/i.test(label) ? "An" : "A";
  if (!collection.length) return { bonus: suited ? 0.8 : 0.4, reason: suited ? `${a} ${label} scent suits the coming ${weatherWord(c)}.` : null };
  if (count === 0) {
    const yours = [...new Set(collection.map((e) => FAMILY_LABEL[e.family]))].slice(0, 2).join(" and ");
    return { bonus: suited ? 1 : 0.6, reason: `Adds ${a.toLowerCase()} ${label} scent: your collection is ${yours}${suited ? `, and the coming ${weatherWord(c)} suits ${label}` : ""}.` };
  }
  if (count === 1) return { bonus: suited ? 0.5 : 0.25, reason: suited ? `A second ${label} option for the coming ${weatherWord(c)}.` : null };
  return { bonus: 0.05, reason: `You already own ${count} ${label} scents.` };
}

function weatherWord(c: Climate): string {
  if (c.season === "monsoon") return "monsoon";
  if (c.feelsC >= 26) return "hot weather";
  if (c.feelsC <= 14) return "cold weather";
  return `${c.season} weather`;
}
