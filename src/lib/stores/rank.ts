/**
 * Ranking picks (pure): "looks good on me, I'd actually wear it, people like it, and the price is good".
 *
 *   score = 0.15 taste + 0.2 colour + 0.2 wardrobe + 0.15 affinity + 0.15 popularity + 0.15 price
 *           − near-copies − "not for me" similarity
 *
 * - affinity: how much of what they own and wear is this kind of piece (more tees for someone who lives in tees),
 *   so picks expand the wardrobe they actually wear, not only its gaps.
 * - popularity: the store's own best-seller order when known (Shopify sort_by=best-selling), else neutral.
 * Then diversify() keeps a mix of categories in the final selection.
 * - taste: words from the taste profile ("prefers"/"avoids" sentences) and the colours the owner actually wears.
 * - colour: the colour suits their skin tone/hair (see suitingColours), neutrals score in between.
 * - wardrobe: new looks it unlocks with owned pieces (gaps-core unlocksForMany) and owned pieces it pairs with.
 * - price: inside this month's budget, cheap for its category, and discount vs MRP.
 * Already owned or wishlisted near-copies are pushed down; exact wishlist URLs are removed.
 * - intent: what the owner says they're looking for ("a few t-shirts") comes first: a named kind of piece gets
 *   +0.3, its group +0.1, a wanted colour +0.06; kinds they said no to and prices over their ceiling are pushed down.
 */
import type { CategoryGroup, Color } from "@/lib/db/schema";
import { unlocksForMany } from "@/lib/money/gaps-core";
import { formatMoney } from "@/lib/money/currency";
import { colorPairHarmony } from "@/lib/stylist/harmony";
import { slotOf, type Slot } from "@/lib/stylist/rules";
import type { StylistItem } from "@/lib/stylist/types";
import { colorFamily, type ColorFamily } from "@/lib/wardrobe/color";
import { plainCopy } from "@/lib/copy";
import { typicalPrice, type Suit } from "./query";
import { NOT_APPAREL } from "./shopify";
import { intentMatch, type ShopIntent } from "./intent";

export type PickCandidate = {
  url: string;
  name: string;
  brand: string | null;
  image: string | null;
  price: number | null;
  mrp: number | null;
  currency: string | null;
  priceVerified: boolean;
  categoryGroup: CategoryGroup;
  category: string;
  colors: Color[];
  formality: number;
  warmth: number;
  occasions: string[];
  /** 0–1 from the store's best-seller order (1 = its top seller); null/undefined = unknown. */
  popularity?: number | null;
};

export type RankContext = {
  owned: readonly (StylistItem & { wearCount?: number })[];
  wishlist: readonly { name: string; sourceUrl: string | null; categoryGroup: CategoryGroup; category: string; colors: Color[] }[];
  suit: Suit;
  tasteProfile: string;
  /** Picks the owner said "Not for me" to. */
  dismissed: readonly { categoryGroup: CategoryGroup; category: string; colors: Color[] }[];
  /** Budget left this month in the candidate's currency (null = no budget). */
  remaining: (currency: string | null) => number | null;
  /** Effective "Include Indian wear" (false: Indian picks unlock nothing). */
  indianWear?: boolean;
  /** "What are you looking for?", parsed (see ./intent). */
  intent?: ShopIntent | null;
  /** Brands they own or wishlist (lower case): picks from them rank higher. */
  brands?: ReadonlySet<string>;
  /** They wear XXL or bigger: plus-size listings are fine. Otherwise they're left out. */
  plusSize?: boolean;
};

const PLUS = /\bplus[- ]?size\b|\b(3|4|5)xl\b/i;
/** A listing's name, normalised, so the same product listed twice collapses (colour variants stay separate picks). */
const productKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export type RankedPick = PickCandidate & {
  score: number;
  unlocks: number;
  goesWith: number;
  discountPct: number | null;
  duplicateOf: string | null;
  reason: string;
  /** Fits what the owner asked for (exact kind or its group). */
  intentMatch: "exact" | "group" | null;
  parts: { taste: number; colour: number; wardrobe: number; affinity: number; popularity: number; price: number; intent: number; penalty: number };
};

const fam = (c: Color | undefined): ColorFamily | null => (c ? colorFamily(c.hex) : null);
const NEUTRAL_FAMILIES = new Set<ColorFamily>(["black", "white", "grey", "navy", "beige"]);
const words = (s: string) => s.toLowerCase().match(/[a-z]+/g) ?? [];
const STOP = new Set(["and", "the", "with", "for", "over", "prefers", "avoids", "likes", "dislikes", "often", "usually", "a", "an", "of", "in", "on", "to", "or", "is", "are", "they", "their", "them", "pieces", "looks", "wear", "wears"]);

/** Liked and avoided words from the taste profile: sentences with avoid/dislike/never/skip count against. */
export function tasteWords(profile: string): { likes: Set<string>; avoids: Set<string> } {
  const likes = new Set<string>(), avoids = new Set<string>();
  for (const sentence of profile.split(/[.;\n]+/)) {
    const neg = /\b(avoid|avoids|dislike|dislikes|never|skips?|not keen|no )\b/i.test(sentence);
    for (const w of words(sentence)) if (w.length > 2 && !STOP.has(w)) (neg ? avoids : likes).add(w);
  }
  for (const w of avoids) likes.delete(w);
  return { likes, avoids };
}

/** Owned pieces the candidate pairs with: complementary slot, harmonious colour, formality within one step. */
const PARTNERS: Record<Slot, Slot[]> = {
  top: ["bottom", "footwear", "outerwear", "layer"],
  bottom: ["top", "footwear", "outerwear", "layer"],
  full: ["footwear", "outerwear", "accessory", "layer"],
  layer: ["top", "bottom", "full"],
  outerwear: ["top", "bottom", "full"],
  footwear: ["top", "bottom", "full"],
  accessory: ["top", "bottom", "full"],
};

export function goesWith(c: PickCandidate, owned: readonly StylistItem[]): number {
  const me = { ...c, id: "cand", laundry: "clean" as const };
  const slots = new Set(PARTNERS[slotOf(me)]);
  const mine = c.colors[0];
  let n = 0;
  for (const o of owned) {
    if (!slots.has(slotOf(o))) continue;
    if (Math.abs(o.formality - c.formality) > 1) continue;
    if (mine && o.colors[0] && colorPairHarmony(mine, o.colors[0]) < 0.6) continue;
    n++;
  }
  return n;
}

const catKey = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, " ").trim().replace(/s\b/g, "");
function similar(a: { categoryGroup: CategoryGroup; category: string; colors: Color[] }, b: { categoryGroup: CategoryGroup; category: string; colors: Color[] }): boolean {
  if (a.categoryGroup !== b.categoryGroup) return false;
  const ca = catKey(a.category), cb = catKey(b.category);
  if (!(ca === cb || ca.includes(cb) || cb.includes(ca))) return false;
  const fa = fam(a.colors[0]), fb = fam(b.colors[0]);
  return fa != null && fa === fb;
}

export function discountPct(price: number | null, mrp: number | null): number | null {
  if (price == null || mrp == null || !(mrp > price) || !(price > 0)) return null;
  return Math.round(((mrp - price) / mrp) * 100);
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const COLOUR_WORDS = [
  "off white", "navy", "black", "white", "ivory", "cream", "beige", "khaki", "camel", "tan", "brown", "chocolate", "olive",
  "green", "sage", "teal", "blue", "indigo", "grey", "gray", "charcoal", "silver", "gold", "mustard", "yellow", "orange",
  "rust", "red", "maroon", "burgundy", "wine", "pink", "peach", "lavender", "purple", "mauve",
];

/** First colour word in a product name ("Women Beige Solid Coat" → "beige"). */
export function colourInName(name: string): string | undefined {
  const n = ` ${name.toLowerCase().replace(/[^a-z ]+/g, " ")} `;
  let best: { word: string; at: number } | undefined;
  for (const w of COLOUR_WORDS) {
    const at = n.indexOf(` ${w} `);
    if (at >= 0 && (!best || at < best.at)) best = { word: w === "gray" ? "grey" : w, at };
  }
  return best?.word;
}

/** "Navy overshirt. Goes with 9 things you own. $79, 40% off." Literal, plainCopy-clean. */
export function reasonLine(p: Pick<RankedPick, "colors" | "category" | "name" | "goesWith" | "unlocks" | "price" | "currency" | "discountPct" | "priceVerified" | "duplicateOf"> & { popularity?: number | null; asked?: boolean }, overBudget = false): string {
  // The product's own name is the best evidence of its colour; the search's colour is only a fallback.
  const colour = colourInName(p.name) ?? p.colors[0]?.name?.toLowerCase().trim();
  const what = (p.category && p.category !== "item" ? p.category : p.name).toLowerCase().trim();
  const parts = [`${cap(colour && !what.includes(colour) ? `${colour} ${what}` : what)}.`];
  if (p.asked) parts.push("What you asked for.");
  if (p.goesWith > 0) parts.push(`Goes with ${p.goesWith} ${p.goesWith === 1 ? "thing" : "things"} you own.`);
  else if (p.unlocks > 0) parts.push(`Unlocks ${p.unlocks} new ${p.unlocks === 1 ? "look" : "looks"}.`);
  if ((p.popularity ?? 0) >= 0.85) parts.push("A best seller.");
  if (p.duplicateOf) parts.push(`Close to your ${p.duplicateOf.toLowerCase()}.`);
  if (p.price != null && p.currency) {
    const money = formatMoney(p.price, p.currency);
    const tail = [p.discountPct != null && p.discountPct >= 5 ? `${p.discountPct}% off` : null, !p.priceVerified ? "price not verified" : null, overBudget ? "over this month's budget" : null].filter(Boolean);
    parts.push(`${money}${tail.length ? `, ${tail.join(", ")}` : ""}.`);
  }
  return plainCopy(parts.join(" "));
}

export function rankPicks(cands: readonly PickCandidate[], ctx: RankContext): RankedPick[] {
  const wishUrls = new Set(ctx.wishlist.map((w) => w.sourceUrl).filter(Boolean) as string[]);
  // Never gift cards and the like; only prices Atelier can budget in (a wrong-region page can answer in THB).
  // Also never plus-size listings for someone who doesn't wear them, never something priced far above a normal price
  // for its kind (more than 6×: ₹28,000 trainers where ₹3,000 is typical) unless that's normal for this store, and
  // one listing per product.
  const seenKeys = new Set<string>();
  // This store's normal price per kind of piece (the median of what it offers): a premium label's shirts are
  // normal for it, a one-off far above the rest isn't.
  const byGroup = new Map<CategoryGroup, number[]>();
  for (const c of cands) if (c.price != null) byGroup.set(c.categoryGroup, [...(byGroup.get(c.categoryGroup) ?? []), c.price]);
  const median = (g: CategoryGroup) => {
    const xs = [...(byGroup.get(g) ?? [])].sort((a, b) => a - b);
    return xs.length ? xs[Math.floor(xs.length / 2)] : null;
  };
  const pool = cands.filter((c) => {
    if (wishUrls.has(c.url) || NOT_APPAREL.test(`${c.name} ${c.category}`) || !(c.currency == null || c.currency === "INR" || c.currency === "CAD")) return false;
    if (!ctx.plusSize && PLUS.test(c.name)) return false;
    const typical = typicalPrice(c.categoryGroup, c.currency);
    const usual = median(c.categoryGroup);
    if (typical && c.price != null && c.price > typical * 6 && !(usual != null && c.price <= usual * 1.5)) return false;
    const k = `${(c.brand ?? "").toLowerCase()}|${productKey(c.name)}`;
    if (k.length > 3 && seenKeys.has(k)) return false;
    seenKeys.add(k);
    return true;
  });
  const asItems: StylistItem[] = pool.map((c, i) => ({ ...c, id: `cand:${i}`, laundry: "clean" }));
  const unlocks = unlocksForMany(ctx.owned, asItems, { indianWear: ctx.indianWear ?? false });

  // Colour families the owner actually wears (wear-weighted share).
  const famWear = new Map<ColorFamily, number>();
  let wearTotal = 0;
  for (const o of ctx.owned) {
    const f = fam(o.colors[0]);
    if (!f) continue;
    const w = 1 + (o.wearCount ?? 0);
    famWear.set(f, (famWear.get(f) ?? 0) + w);
    wearTotal += w;
  }
  const { likes, avoids } = tasteWords(ctx.tasteProfile);
  const suits = new Set(ctx.suit.families);

  // What they own and wear, by category group and by category (wear-weighted): the wardrobe they actually live in.
  const groupWear = new Map<CategoryGroup, number>(), catWear = new Map<string, number>();
  let ownTotal = 0;
  for (const o of ctx.owned) {
    const w = 1 + Math.min(o.wearCount ?? 0, 20) * 0.25;
    groupWear.set(o.categoryGroup, (groupWear.get(o.categoryGroup) ?? 0) + w);
    catWear.set(catKey(o.category), (catWear.get(catKey(o.category)) ?? 0) + w);
    ownTotal += w;
  }

  const out = pool.map((c, i): RankedPick => {
    const f = fam(c.colors[0]);
    const text = new Set(words(`${c.name} ${c.category} ${c.colors.map((x) => x.name).join(" ")}`));
    let likeHits = 0, avoidHits = 0;
    for (const w of text) {
      if (likes.has(w)) likeHits++;
      if (avoids.has(w)) avoidHits++;
    }
    const wornShare = f && wearTotal ? (famWear.get(f) ?? 0) / wearTotal : 0;
    const taste = Math.max(0, Math.min(1, 0.4 + 0.2 * Math.min(likeHits, 2) - 0.4 * Math.min(avoidHits, 1) + Math.min(wornShare * 1.5, 0.3)));
    const colour = f == null ? 0.5 : suits.has(f) ? 1 : NEUTRAL_FAMILIES.has(f) ? 0.65 : 0.25;

    const u = unlocks.get(`cand:${i}`)?.count ?? 0;
    const gw = goesWith(c, ctx.owned);
    // Pairing with what they own matters more than opening up a category they don't wear.
    const wardrobe = Math.min(1, 0.35 * Math.min(u / 10, 1) + 0.65 * Math.min(gw / 6, 1));
    const groupShare = ownTotal ? (groupWear.get(c.categoryGroup) ?? 0) / ownTotal : 0;
    const catShare = ownTotal ? (catWear.get(catKey(c.category)) ?? 0) / ownTotal : 0;
    const affinity = ownTotal ? Math.min(1, 1.6 * groupShare + 1.5 * catShare) : 0.5;
    const popularity = c.popularity ?? 0.5;

    const remaining = ctx.remaining(c.currency);
    const overBudget = remaining != null && c.price != null && c.price > remaining;
    const typical = typicalPrice(c.categoryGroup, c.currency);
    const ratio = typical && c.price != null ? c.price / typical : 1;
    const cheapness = Math.max(0, Math.min(1, (1.5 - ratio) / 0.9)); // ≤0.6× typical → 1, ≥1.5× → 0
    const disc = discountPct(c.price, c.mrp);
    const price = c.price == null ? 0.2 : overBudget ? 0 : Math.min(1, 0.55 * cheapness + 0.3 * Math.min((disc ?? 0) / 50, 1) + 0.15);

    const dupOwned = ctx.owned.find((o) => similar(c, o));
    const dupWish = ctx.wishlist.find((w) => similar(c, w));
    const disliked = ctx.dismissed.some((d) => similar(c, d) || (d.categoryGroup === c.categoryGroup && catKey(d.category) === catKey(c.category)));
    // A near-copy (same kind of piece, same colour family) is only nudged down: a new tee in a colour they own is
    // still a fine pick for someone who wears tees; the reason line says what it's close to.
    // Far above a normal price for the category (a ₹13,000 sweater where ₹1,500 is typical) is marked down.
    const pricey = ratio > 4 ? 0.1 : 0;
    // Suspiciously cheap for its kind (a ₹337 tee where ₹1,500 is typical) usually means a no-name basic.
    const cheap = ratio < 0.3 ? 0.08 : 0;
    // No store photo (the search found the page but not its image): a drawing stands in, so photos come first.
    const noPhoto = c.image ? 0 : 0.06;
    const penalty = noPhoto + (dupOwned ? 0.15 : 0) + (dupWish ? 0.25 : 0) + (disliked ? 0.3 : 0) + (overBudget ? 0.2 : 0) + pricey + cheap + (c.priceVerified ? 0 : 0.05);

    // What they asked for outranks everything else; a named kind they said no to sinks.
    const it = ctx.intent;
    const match = it?.wants.length ? intentMatch(c, it.wants) : null;
    let intent = 0;
    if (it) {
      if (match === "exact") intent += 0.3;
      else if (match === "group") intent += 0.1;
      if (it.colors.length && f && it.colors.some((x) => x.family === f)) intent += it.wants.length && !match ? 0.02 : 0.06;
      if (it.avoids.length && intentMatch(c, it.avoids) === "exact") intent -= 0.4;
      if (it.maxPrice != null && c.price != null && c.price > it.maxPrice) intent -= c.price > it.maxPrice * 1.25 ? 0.3 : 0.12;
    }

    // A brand they already buy (Rare Rabbit, Andamen…): the label's cut and quality are known to suit them.
    const ownBrand = !!c.brand && !!ctx.brands?.has(c.brand.toLowerCase().trim());
    const raw = 0.15 * taste + 0.2 * colour + 0.2 * wardrobe + 0.15 * affinity + 0.15 * popularity + 0.15 * price + intent - penalty + (ownBrand ? 0.08 : 0);
    const score = Math.round(Math.max(0, Math.min(1, raw)) * 1000) / 10;
    const duplicateOf = dupOwned ? dupOwned.name || dupOwned.category : null;
    const base = { ...c, score, unlocks: u, goesWith: gw, discountPct: disc, duplicateOf, intentMatch: match, parts: { taste, colour, wardrobe, affinity, popularity, price, intent, penalty } };
    return { ...base, reason: reasonLine({ ...base, asked: match === "exact" }, overBudget) };
  });
  out.sort((a, b) => b.score - a.score || (a.price ?? Infinity) - (b.price ?? Infinity) || a.url.localeCompare(b.url));
  return out;
}

/**
 * The final selection, with variety: greedily take the best remaining pick, but each pick already taken from the same
 * category group costs 6 points and from the same category 4 more, so a store's picks mix tees, trousers, shoes and
 * the odd jacket instead of a wall of one kind. Order of the result = order taken.
 * Picks that match what the owner asked for cost only 1 point per earlier match, so a request for t-shirts fills
 * most of the selection with t-shirts and leaves a few slots for the best of the rest.
 */
const SMALL_GROUPS = new Set<CategoryGroup>(["accessory", "jewellery", "watch", "bag"]);
const groupCap = (g: CategoryGroup) => (SMALL_GROUPS.has(g) ? 2 : 4);

export function diversify(ranked: readonly RankedPick[], keep: number): RankedPick[] {
  const left = [...ranked];
  const taken: RankedPick[] = [];
  const groupN = new Map<CategoryGroup, number>(), catN = new Map<string, number>();
  let asked = 0;
  while (taken.length < keep && left.length) {
    let best = 0, bestScore = -Infinity;
    left.forEach((p, i) => {
      // A store's picks are a mix: at most 4 of one kind (tops, bottoms…) and 2 accessories, unless you asked for it.
      if (p.intentMatch !== "exact" && (groupN.get(p.categoryGroup) ?? 0) >= groupCap(p.categoryGroup)) return;
      const eff = p.intentMatch === "exact" ? p.score - 1 * asked : p.score - 6 * (groupN.get(p.categoryGroup) ?? 0) - 4 * (catN.get(catKey(p.category)) ?? 0);
      if (eff > bestScore) { bestScore = eff; best = i; }
    });
    if (bestScore === -Infinity) break; // only over-represented kinds left: fewer picks beats a page of one thing
    const [p] = left.splice(best, 1);
    taken.push(p);
    if (p.intentMatch === "exact") asked++;
    groupN.set(p.categoryGroup, (groupN.get(p.categoryGroup) ?? 0) + 1);
    catN.set(catKey(p.category), (catN.get(catKey(p.category)) ?? 0) + 1);
  }
  return taken;
}
