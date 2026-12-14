/**
 * Your perfume taste and budget, and the pure pieces of "perfumes to try": dupe detection, buy links, the search
 * prompt and validation of what the search returns. No I/O.
 */
import { FAMILY_LABEL, type Climate, type FragranceEntry, type ScentFamily } from "./core";

export type FragranceStyle = "dupes" | "crowd" | "middle_eastern" | "designer" | "niche" | "long_lasting";
export const FRAGRANCE_STYLES: readonly FragranceStyle[] = ["dupes", "crowd", "middle_eastern", "designer", "niche", "long_lasting"];
export const STYLE_LABEL: Record<FragranceStyle, string> = {
  dupes: "Dupes and inspired-by",
  crowd: "Widely loved, safe crowd-pleasers",
  middle_eastern: "Middle Eastern houses",
  designer: "Designer originals",
  niche: "Niche and unusual",
  long_lasting: "Long-lasting, strong projection",
};

export type FragrancePrefs = {
  styles: FragranceStyle[];
  /** Most you'd pay for one bottle, in `currency`. null = use the Shop limit. */
  maxPrice: number | null;
  currency: "INR" | "CAD";
  /** Your own words ("love Sauvage, no very sweet scents"). */
  notes: string;
  /** Recommendations you said no to (lower-case "name|brand"), so they aren't suggested again. */
  dismissed: string[];
};

export const DEFAULT_PREFS = (currency: "INR" | "CAD"): FragrancePrefs => ({ styles: ["crowd"], maxPrice: null, currency, notes: "", dismissed: [] });

export function parsePrefs(v: unknown, currency: "INR" | "CAD"): FragrancePrefs {
  const o = (v ?? {}) as Partial<FragrancePrefs>;
  const styles = Array.isArray(o.styles) ? (o.styles.filter((s) => (FRAGRANCE_STYLES as readonly string[]).includes(s)) as FragranceStyle[]) : DEFAULT_PREFS(currency).styles;
  const maxPrice = typeof o.maxPrice === "number" && Number.isFinite(o.maxPrice) && o.maxPrice > 0 ? Math.round(o.maxPrice) : null;
  return {
    styles: [...new Set(styles)],
    maxPrice,
    currency: o.currency === "CAD" || o.currency === "INR" ? o.currency : currency,
    notes: typeof o.notes === "string" ? o.notes.slice(0, 300) : "",
    dismissed: Array.isArray(o.dismissed) ? o.dismissed.filter((d) => typeof d === "string").slice(-100) : [],
  };
}

/** Middle Eastern perfume houses, and designer houses: what the houses filter and the searches name. */
export const MIDDLE_EASTERN_HOUSES = ["Lattafa", "Armaf", "Afnan", "Rasasi", "Al Haramain", "Maison Alhambra", "Swiss Arabian", "Ajmal", "Arabian Oud", "Ard Al Zaafaran", "French Avenue", "Fragrance World", "Khadlaj", "Nabeel"];
export const DESIGNER_HOUSES = ["Dior", "Chanel", "Yves Saint Laurent", "YSL", "Giorgio Armani", "Armani", "Versace", "Prada", "Paco Rabanne", "Rabanne", "Jean Paul Gaultier", "Valentino", "Dolce & Gabbana", "Givenchy", "Hugo Boss", "Montblanc", "Azzaro", "Burberry", "Carolina Herrera", "Tom Ford", "Gucci", "Hermès", "Hermes", "Bvlgari", "Calvin Klein", "Davidoff", "Issey Miyake"];
const houseRe = (list: readonly string[]) => new RegExp(`\\b(${list.map((h) => h.replace(/[.*+?^${}()|[\]\\&]/g, (c) => (c === "&" ? "&" : `\\${c}`))).join("|")})\\b`, "i");
const ME_RE = houseRe(MIDDLE_EASTERN_HOUSES);
const DESIGNER_RE = houseRe(DESIGNER_HOUSES);

/** The houses the person's taste asks for ("" = no preference), for search prompts. */
export function preferredHouses(styles: readonly FragranceStyle[]): string {
  const parts: string[] = [];
  if (styles.includes("middle_eastern")) parts.push(`Middle Eastern houses (${MIDDLE_EASTERN_HOUSES.slice(0, 8).join(", ")})`);
  if (styles.includes("designer")) parts.push(`designer houses (Dior, Chanel, YSL, Armani, Versace, Prada, Paco Rabanne, Jean Paul Gaultier, Valentino)`);
  return parts.join(" and ");
}

/**
 * A clone combo or knock-off rather than a real bottle: "Creed Aventus | Paco Rabanne 1 Million | LV Imagination"
 * packs, "inspired" perfumes from no-name labels, combos, gift sets and testers. Never a pick.
 */
export function isKnockoff(text: string): boolean {
  return (text.match(/\|/g)?.length ?? 0) >= 2 || /\b(inspired|combo|pack of \d|set of \d|gift ?set|gift ?pack|giftpack|tester|decant|samples?|mini set|travel set|vials?|\d+ ?ml x \d|\+ .* inspired)\b/i.test(text);
}

/** Is this a designer-house perfume (Dior, Chanel, YSL…)? */
export const isDesignerHouse = (text: string) => DESIGNER_RE.test(text);

/** Is this product from a house the person's taste asks for? */
export function fromPreferredHouse(text: string, styles: readonly FragranceStyle[]): boolean {
  return (styles.includes("middle_eastern") && ME_RE.test(text)) || (styles.includes("designer") && DESIGNER_RE.test(text));
}

/** Houses known for dupes and inspired-by perfumes. */
const DUPE_HOUSES = /\b(armaf|lattafa|afnan|rasasi|al haramain|maison alhambra|french avenue|fragrance world|zara|dossier|alt\.? fragrances|bella vita|the perfume co|perfora|wild stone|ajmal|swiss arabian|paris corner|club de nuit)\b/i;
const DUPE_WORDS = /\b(inspired by|inspiration|impression of|our (?:version|take) of|dupe|clone|alternative to|similar to|smells like|twist on)\b/i;

/** Does a product read like a dupe or inspired-by perfume? */
export function isDupe(text: string): boolean {
  return DUPE_WORDS.test(text) || DUPE_HOUSES.test(text);
}

export const dismissKey = (name: string, brand: string | null) => `${name} | ${brand ?? ""}`.toLowerCase().replace(/\s+/g, " ").trim();

/** Where to buy perfumes, by currency: big shops that sell a wide range, with a search URL for each. */
export const PERFUME_SHOPS: Record<"INR" | "CAD", { name: string; domain: string; search: (q: string) => string }[]> = {
  INR: [
    { name: "Amazon", domain: "amazon.in", search: (q) => `https://www.amazon.in/s?k=${encodeURIComponent(q)}` },
    { name: "Nykaa", domain: "nykaa.com", search: (q) => `https://www.nykaa.com/search/result/?q=${encodeURIComponent(q)}` },
    { name: "Myntra", domain: "myntra.com", search: (q) => `https://www.myntra.com/${encodeURIComponent(q.toLowerCase().replace(/\s+/g, "-"))}` },
    { name: "Tata CLiQ", domain: "tatacliq.com", search: (q) => `https://www.tatacliq.com/search/?searchCategory=all&text=${encodeURIComponent(q)}` },
  ],
  CAD: [
    { name: "Amazon", domain: "amazon.ca", search: (q) => `https://www.amazon.ca/s?k=${encodeURIComponent(q)}` },
    { name: "Sephora", domain: "sephora.com", search: (q) => `https://www.sephora.com/ca/en/search?keyword=${encodeURIComponent(q)}` },
    { name: "FragranceBuy", domain: "fragrancebuy.ca", search: (q) => `https://fragrancebuy.ca/search?q=${encodeURIComponent(q)}` },
  ],
};

export type PerfumeRec = {
  name: string;
  brand: string | null;
  /** The famous perfume it's a dupe of, when it is one. */
  inspiredBy: string | null;
  family: ScentFamily | null;
  price: number | null;
  currency: "INR" | "CAD";
  why: string;
  /** Key notes, short ("bergamot, ambroxan, cedar"). */
  notes: string | null;
  /** How long it lasts ("7–9 hours"). */
  longevity: string | null;
  /** Its Fragrantica page, when the search found it. */
  research: string | null;
  /** A product page the search found (verified), then store searches. */
  links: { label: string; url: string }[];
};

/** The search prompt for perfumes to try. */
export function recommendPrompt(o: { collection: readonly FragranceEntry[]; prefs: FragrancePrefs; cap: number; designerCap?: number; climate: Climate; gaps: ScentFamily[]; who: string; country: string }): string {
  const cur = o.prefs.currency === "INR" ? "₹" : "C$";
  const owned = o.collection.length ? o.collection.map((e) => `${e.name}${e.brand ? ` (${e.brand})` : ""}, ${FAMILY_LABEL[e.family]}`).join("; ") : "nothing yet";
  const styles = o.prefs.styles.length ? o.prefs.styles.map((s) => STYLE_LABEL[s].toLowerCase()).join(", ") : "no strong preference";
  const avoid = o.prefs.dismissed.length ? ` Do not suggest: ${o.prefs.dismissed.slice(-20).join("; ")}.` : "";
  return [
    `Recommend 8 ${o.who} perfumes to buy in ${o.country}, each costing at most ${cur}${o.cap} for a full bottle${o.designerCap && o.designerCap > o.cap && o.prefs.styles.includes("designer") ? ` (designer-house bottles may cost up to ${cur}${o.designerCap}; include at least 3 genuine designer perfumes)` : ""}, that the shopper does not already own.`,
    `They own: ${owned}.`,
    `Their taste: ${styles}.${o.prefs.notes ? ` In their words: "${o.prefs.notes}".` : ""}`,
    o.prefs.styles.includes("dupes") ? `Include well-reviewed dupes of famous perfumes (Armaf, Lattafa, Afnan, Zara, Bella Vita and similar) and name the original each one is inspired by.` : "",
    o.prefs.styles.includes("crowd") ? `Favour widely liked, mass-appealing scents that get compliments and suit most settings.` : "",
    preferredHouses(o.prefs.styles) ? `Pick from ${preferredHouses(o.prefs.styles)} only; no Indian mass-market brands.` : "",
    `The coming weeks: about ${Math.round(o.climate.feelsC)}°C, ${o.climate.season}${o.climate.rainy ? ", humid and rainy" : ""}. Scent families their collection lacks that suit this: ${o.gaps.map((g) => FAMILY_LABEL[g]).join(", ") || "none in particular"}.`,
    `Research each one on Fragrantica (notes, accords, rating and votes, longevity, "smells like") and only pick well-rated, widely reviewed perfumes. Then find where it's sold in ${o.country} (Amazon, Nykaa, Myntra, Tata CLiQ, the brand's own site) at or under the budget.`,
    `For each give: exact name, brand, the original it is inspired by (or null), scent family, 3 to 5 key notes, typical longevity, typical price in ${o.prefs.currency}, the Fragrantica page URL, a product page URL if you found one, and one short sentence on why it fits them (the gap it fills, or the original it smells like).${avoid}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** The Fragrantica page, kept only if the search actually returned it (the model makes URLs up otherwise). */
export function researchLink(url: string | null | undefined, sources: readonly { url: string }[]): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (!/(^|\.)fragrantica\.com$/.test(u.hostname) || u.protocol !== "https:") return null;
    const norm = (x: string) => x.replace(/[?#].*$/, "").replace(/\/$/, "");
    return sources.some((s) => norm(s.url) === norm(u.href)) ? u.href : null;
  } catch {
    return null;
  }
}

/** Keep a product URL only if a search actually returned that page (models make URLs up); always add store searches. */
export function buildLinks(r: { name: string; brand: string | null; url?: string | null }, sources: readonly { url: string }[], currency: "INR" | "CAD"): { label: string; url: string }[] {
  const links: { label: string; url: string }[] = [];
  const shops = PERFUME_SHOPS[currency];
  if (r.url) {
    try {
      const u = new URL(r.url);
      const norm = (x: string) => x.replace(/[?#].*$/, "").replace(/\/$/, "");
      const found = sources.some((s) => norm(s.url) === norm(u.href));
      const shop = shops.find((s) => u.hostname === s.domain || u.hostname.endsWith(`.${s.domain}`));
      if (found && u.protocol === "https:") links.push({ label: shop ? `On ${shop.name}` : `On ${u.hostname.replace(/^www\./, "")}`, url: u.href });
    } catch {
      /* not a URL */
    }
  }
  const q = `${r.brand ? `${r.brand} ` : ""}${r.name}`;
  for (const s of shops.slice(0, 2)) links.push({ label: `Search ${s.name}`, url: s.search(q) });
  return links;
}
