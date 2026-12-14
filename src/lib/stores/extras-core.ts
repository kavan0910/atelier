/**
 * Shop extras beyond clothing: fragrance and caps. Pure helpers (no I/O).
 *
 * Atelier picks the sites (EXTRA_SITES, by currency); you can add your own. Each site is an ordinary store row
 * tagged with its kind in your settings, so the store machinery (catalogue or AI search, price tracking, wishlist)
 * works unchanged, while these stores don't count against the clothing watch list. Picks must fit under a price
 * cap: the kind's usual ceiling, or what's left of this month's budget if that's lower.
 */
import { formatMoney } from "@/lib/money/currency";
import type { Frame } from "@/lib/money/gaps-core";
import type { Color } from "@/lib/db/schema";
import type { PickCandidate, RankedPick } from "./rank";

export type ExtraKind = "fragrance" | "caps";
export type StoreKind = "clothing" | ExtraKind;
export const EXTRA_KINDS: readonly ExtraKind[] = ["fragrance", "caps"];
export const EXTRA_LABEL: Record<ExtraKind, string> = { fragrance: "Fragrance", caps: "Caps" };
/** Per kind: at most this many extra sites. */
export const MAX_EXTRA_STORES = 12;
/** Picks kept per site. */
export const EXTRA_PICKS_PER_STORE = 8;

export type ExtraSite = { name: string; domain: string; currency: "INR" | "CAD" };

/**
 * Perfume encyclopedias and communities: great for notes, ratings and "smells like", but nothing to buy. They're never
 * searched as shops; "perfumes to try" reads them for research instead.
 */
export const REFERENCE_SITES: readonly string[] = ["fragrantica.com", "basenotes.com", "parfumo.com", "parfumo.net", "wikiparfum.com", "fragrancex.com/blog"];
export const isReferenceSite = (domain: string) => REFERENCE_SITES.some((d) => domain === d || domain.endsWith(`.${d}`));
/** Shops whose sites don't sell in India (US-only sites): an INR budget can't use them. */
const NOT_IN_INDIA: readonly string[] = ["sephora.com", "ulta.com", "nordstrom.com", "macys.com", "fragrancenet.com", "fragrancex.com", "bloomingdales.com"];
export const notSoldIn = (domain: string, currency: string) => currency === "INR" && NOT_IN_INDIA.some((d) => domain === d || domain.endsWith(`.${d}`));
export const notSoldNote = (name: string) =>
  `${name}'s site doesn't sell in India (it prices in US dollars), so it can't count against your INR budget. For designer perfume in India, try Nykaa Luxe or Tata CLiQ Luxury.`;

export const referenceNote = (name: string) =>
  `${name} is a perfume encyclopedia, not a shop, so there's nothing to buy there. Atelier reads it to research your perfume suggestions instead (Wardrobe → Perfumes).`;

/** The sites Atelier starts you with, per currency. Shops that sell men's fragrance or caps in that country. */
export const EXTRA_SITES: Record<"INR" | "CAD", Record<ExtraKind, ExtraSite[]>> = {
  INR: {
    // Middle Eastern houses and designer fragrance, from Indian shops that sell originals in INR and whose catalogues can
    // be read: multi-brand perfume shops (Lattafa, Armaf, Afnan, Rasasi next to Dior, Chanel, YSL), Al Haramain's
    // Indian site, and Parcos, an authorised designer retailer.
    fragrance: [
      { name: "Belvish", domain: "belvish.com", currency: "INR" },
      { name: "Perfume Network", domain: "perfumenetwork.in", currency: "INR" },
      { name: "Friday Charm", domain: "fridaycharm.com", currency: "INR" },
      { name: "Perfume Palace", domain: "perfumepalace.in", currency: "INR" },
      { name: "Perfume Plus", domain: "perfumeplus.in", currency: "INR" },
      { name: "Al Haramain India", domain: "alharamainperfumes.in", currency: "INR" },
      { name: "Parcos", domain: "parcos.com", currency: "INR" },
    ],
    caps: [
      { name: "Urban Monkey", domain: "urbanmonkey.com", currency: "INR" },
      { name: "Bonkers Corner", domain: "bonkerscorner.com", currency: "INR" },
      { name: "Redwolf", domain: "redwolf.in", currency: "INR" },
      { name: "The Souled Store", domain: "thesouledstore.com", currency: "INR" },
    ],
  },
  CAD: {
    fragrance: [
      { name: "FragranceBuy", domain: "fragrancebuy.ca", currency: "CAD" },
      { name: "Sephora", domain: "sephora.com", currency: "CAD" },
    ],
    caps: [
      { name: "Lids", domain: "lids.ca", currency: "CAD" },
      { name: "New Era", domain: "newera.ca", currency: "CAD" },
    ],
  },
};

const FRAGRANCE = /\b(perfumes?|eau de (?:parfum|toilette|cologne)|edp|edt|parfum|colognes?|attars?|ittar|fragrances?|scent)\b/i;
const NOT_FRAGRANCE = /\b(deodorants?|deo|body (?:wash|lotion|mist|spray)|shampoo|soap|candles?|diffusers?|room spray|car (?:freshener|perfume)|refill|tester|samples?|discovery (?:set|kit)|shower gel|face wash|beard oil)\b/i;
const CAPS = /\b(caps?|snapbacks?|trucker|baseball|dad hats?|hats?|bucket hats?|beanies?|5-panel|six-panel)\b/i;
const NOT_CAPS = /\b(capsules?|caps? sleeves?|cape|bottle cap|lens cap|kneecap|mouse ?pad|t-?shirts?|tees?|hoodies?|joggers?|shorts|balaclavas?|ski masks?|face masks?|neck warmers?|bandanas?|socks|keychains?|pins?|stickers?|patch(?:es)?)\b/i;

/** Does a product (title, type, tags) belong in this section? */
export function extraMatch(kind: ExtraKind, text: string): boolean {
  return kind === "fragrance" ? FRAGRANCE.test(text) && !NOT_FRAGRANCE.test(text) : CAPS.test(text) && !NOT_CAPS.test(text);
}

/** How a matching product is filed (as an accessory in the wardrobe model). */
export const EXTRA_FILING: Record<ExtraKind, { categoryGroup: "accessory"; category: string }> = {
  fragrance: { categoryGroup: "accessory", category: "fragrance" },
  caps: { categoryGroup: "accessory", category: "cap" },
};

/**
 * The most a pick may cost, from the person's settings (Me → Settings → Fragrance & caps):
 *   per item   their own limit (per bottle / per cap), else the kind's usual ceiling capped by what's left of the
 *              month's overall budget
 *   fragrance  also never more than what's left of the monthly fragrance budget, when one is set (0 = spent)
 */
export function extraLimit(kind: ExtraKind, currency: "INR" | "CAD", o: { perItem: number | null; remainingOverall: number | null; fragranceLeft: number | null }): number {
  let cap = o.perItem ?? extraPriceCap(kind, currency, o.remainingOverall);
  if (kind === "fragrance" && o.fragranceLeft != null) cap = Math.min(cap, Math.max(0, o.fragranceLeft));
  return Math.max(0, Math.round(cap));
}

/** The usual most per designer bottle, per currency (a designer 100 ml is typically ₹8,000–12,000 / C$150–200). */
export const DESIGNER_CEILING: Record<"INR" | "CAD", number> = { INR: 12000, CAD: 200 };

/** A kind's usual ceiling, per currency. */
export const extraCeiling = (kind: ExtraKind, currency: "INR" | "CAD") => CEILING[currency][kind];
const CEILING: Record<"INR" | "CAD", Record<ExtraKind, number>> = { INR: { fragrance: 3000, caps: 1500 }, CAD: { fragrance: 150, caps: 50 } };

/** The most a pick may cost: the kind's ceiling, or this month's remaining budget if lower (and still positive). */
export function extraPriceCap(kind: ExtraKind, currency: "INR" | "CAD", remaining: number | null): number {
  const c = CEILING[currency][kind];
  return remaining != null && remaining > 0 ? Math.min(c, remaining) : c;
}

const NEUTRAL = /\b(black|white|off[- ]?white|grey|gray|charcoal|navy|beige|cream|khaki|olive|brown|tan|stone|sand)\b/i;
const FOR_HER = /\b(for her|pour femme|femme|women|woman|womens|women's|ladies|girls?)\b/i;
const FOR_HIM = /\b(for him|pour homme|homme|men|mens|men's)\b/i;
const MASC_SCENT = /\b(for men|men's|homme|pour homme|man|him)\b/i;

/**
 * Rank a section's candidates: only those under the cap, then by the store's best-seller order, discount, value for
 * money, and (caps) a colour that suits the wardrobe. Returns ranked picks with a plain reason line.
 */
export function rankExtras(
  cands: readonly PickCandidate[],
  o: { kind: ExtraKind; cap: number; currency: "INR" | "CAD"; frame: Frame; suit: readonly string[]; dismissed: ReadonlySet<string>; keep?: number },
): RankedPick[] {
  const suit = new RegExp(`\\b(${o.suit.map((s) => s.replace(/[^a-z ]/gi, "")).filter(Boolean).join("|") || "-"})\\b`, "i");
  const seen = new Set<string>();
  const out: RankedPick[] = [];
  for (const c of cands) {
    if (c.price == null || c.price > o.cap || o.dismissed.has(c.url)) continue;
    if (o.frame === "masculine" && FOR_HER.test(c.name)) continue;
    if (o.frame === "feminine" && FOR_HIM.test(c.name)) continue;
    const key = c.name.toLowerCase().replace(/\s+/g, " ").trim();
    if (seen.has(key)) continue;
    seen.add(key);
    const disc = c.mrp && c.mrp > c.price ? Math.round(((c.mrp - c.price) / c.mrp) * 100) : null;
    const colourText = `${c.name} ${(c.colors as Color[]).map((x) => x.name).join(" ")}`;
    const colourFit = o.kind === "caps" ? (suit.test(colourText) ? 1 : NEUTRAL.test(colourText) ? 0.8 : 0.3) : o.frame === "masculine" && MASC_SCENT.test(c.name) ? 1 : 0.6;
    const popularity = c.popularity ?? 0.5;
    const value = 1 - c.price / o.cap; // cheaper within the cap is a little better
    const score = 0.45 * popularity + 0.2 * Math.min(1, (disc ?? 0) / 40) + 0.15 * value + 0.2 * colourFit;
    const parts = [`${formatMoney(c.price, o.currency)}, under your ${formatMoney(o.cap, o.currency)} limit for ${EXTRA_LABEL[o.kind].toLowerCase()}.`];
    if (popularity >= 0.85) parts.push("A best seller.");
    if (disc != null && disc >= 5) parts.push(`${disc}% off.`);
    if (o.kind === "caps" && colourFit === 1) parts.push("In a colour you wear.");
    if (!c.priceVerified) parts.push("Price not verified.");
    out.push({
      ...c,
      score,
      unlocks: 0,
      goesWith: 0,
      discountPct: disc,
      duplicateOf: null,
      reason: parts.join(" "),
      intentMatch: null,
      parts: { taste: 0, colour: colourFit, wardrobe: 0, affinity: 0, popularity, price: value, intent: 0, penalty: 0 },
    });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, o.keep ?? EXTRA_PICKS_PER_STORE);
}

/** The AI search for a section on one site: short, direct queries (who it's for and the price cap). */
export function extraSearch(kind: ExtraKind, o: { domain: string; storeName: string; currency: "INR" | "CAD"; cap: number; frame: Frame; houses?: string }): { prompt: string; queries: string[] } {
  const who = o.frame === "masculine" ? "men's" : o.frame === "feminine" ? "women's" : "unisex";
  const cap = formatMoney(o.cap, o.currency);
  const what = kind === "fragrance" ? ["eau de parfum", "perfume", "best selling perfume"] : ["cap", "baseball cap", "snapback cap"];
  // Taste names the houses (Middle Eastern, designer): search for them by name, not generic "perfume".
  const queries = kind === "fragrance" && o.houses ? [`${who} Lattafa Armaf Afnan perfume under ${cap}`, `${who} designer eau de parfum Dior YSL Armani under ${cap}`, `${who} best selling perfume under ${cap}`].filter((q) => (o.houses!.includes("Middle Eastern") || !/Lattafa/.test(q)) && (o.houses!.includes("designer") || !/Dior/.test(q))) : what.map((w) => `${who} ${w} under ${cap}`);
  const prompt = `Find up to 12 ${who} ${kind === "fragrance" ? "perfumes (eau de parfum, eau de toilette, attar; not deodorants, body mists or gift sets)" : "caps and hats (baseball caps, snapbacks, trucker and dad caps, bucket hats)"} that are in stock on ${o.storeName} (${o.domain}) and cost at most ${cap}.${kind === "fragrance" && o.houses ? ` Only from ${o.houses}; no Indian mass-market brands.` : ""} Prefer the store's best sellers and well-reviewed products. Not for children. For each product give its exact product page URL on ${o.domain}, name, price and currency, and photo URL.`;
  return { prompt, queries };
}
