/**
 * The search brief sent to the AI (pure). It carries garment attributes, sizes and price ranges only: never the
 * owner's name, photos, measurements or anything else personal. Skin tone and hair colour are reduced to a list of
 * colour names here, on our side; only those colour names leave the server.
 */
import { z } from "zod";
import { CATEGORY_GROUPS, type BodyFrame, type CategoryGroup, type Measurements } from "@/lib/db/schema";
import { colorFamily, hexToHsl, type ColorFamily } from "@/lib/wardrobe/color";
import { formatMoney } from "@/lib/money/currency";
import { intentSummary, type ShopIntent } from "./intent";

// ───────────── colours that suit the owner ─────────────

export type Suit = { names: string[]; families: ColorFamily[]; note: string };

const NEUTRAL_SUIT: Suit = { names: ["navy", "white", "grey", "olive", "black"], families: ["navy", "white", "grey", "green", "black"], note: "classic neutrals" };

/**
 * A simple seasonal-colour reading: undertone from the skin's hue/saturation, depth from lightness, contrast from
 * the skin-hair lightness gap. Returns colour names to search for and the families they map to.
 */
export function suitingColours(skinHex: string | null | undefined, hairHex?: string | null): Suit {
  const skin = skinHex ? hexToHsl(skinHex) : null;
  if (!skin) return NEUTRAL_SUIT;
  const hair = hairHex ? hexToHsl(hairHex) : null;
  // Warm skin leans yellow-orange (hue ≥ ~24°) with some saturation; cooler skin sits nearer pink-red.
  const warm = skin.h >= 24 && skin.h <= 60 && skin.s > 0.25;
  const deep = skin.l < 0.45;
  const contrast = hair ? Math.abs(skin.l - hair.l) > 0.35 : deep ? false : true;
  if (deep) {
    return warm
      ? { names: ["white", "mustard", "emerald", "rust", "cobalt", "olive"], families: ["white", "yellow", "green", "orange", "blue"], note: "rich warm colours and crisp white" }
      : { names: ["white", "cobalt", "emerald", "maroon", "fuchsia", "navy"], families: ["white", "blue", "green", "red", "pink", "navy"], note: "jewel tones and crisp white" };
  }
  if (warm) {
    return contrast
      ? { names: ["olive", "rust", "camel", "teal", "cream", "brown"], families: ["green", "orange", "beige", "blue", "white", "brown"], note: "earthy warm colours" }
      : { names: ["camel", "peach", "sage", "cream", "warm brown", "coral"], families: ["beige", "orange", "green", "white", "brown", "pink"], note: "soft warm colours" };
  }
  return contrast
    ? { names: ["navy", "charcoal", "white", "burgundy", "emerald", "cobalt"], families: ["navy", "grey", "white", "red", "green", "blue"], note: "cool, high-contrast colours" }
    : { names: ["dusty blue", "lavender", "soft grey", "rose", "navy", "mint"], families: ["blue", "purple", "grey", "pink", "navy", "green"], note: "soft cool colours" };
}

// ───────────── sizes (from measurements; only the size labels are sent) ─────────────

export function sizeHints(m: Measurements, frame: BodyFrame): string[] {
  const out: string[] = [];
  const pick = (v: number, bands: [number, string][]) => bands.find(([max]) => v < max)?.[1] ?? bands.at(-1)![1];
  if (m.chestCm) {
    const bands: [number, string][] =
      frame === "feminine"
        ? [[82, "XS"], [88, "S"], [94, "M"], [100, "L"], [108, "XL"], [Infinity, "XXL"]]
        : [[88, "XS"], [96, "S"], [102, "M"], [110, "L"], [118, "XL"], [Infinity, "XXL"]];
    out.push(`tops in size ${pick(m.chestCm, bands)}`);
  }
  if (m.waistCm) out.push(frame === "feminine" ? `bottoms for a ${Math.round(m.waistCm / 2.54)} inch waist` : `trousers in waist ${Math.round(m.waistCm / 2.54)}`);
  return out;
}

// ───────────── prices ─────────────

/** Typical price of a mid-market piece per category, used for "good price" and the search price cap. */
export const TYPICAL_PRICE: Record<"INR" | "CAD", Record<CategoryGroup, number>> = {
  INR: { top: 1500, bottom: 2000, one_piece: 2500, outerwear: 3500, ethnic_top: 2000, ethnic_bottom: 1200, ethnic_set: 4500, drape: 5000, footwear: 3000, accessory: 1000, jewellery: 1500, watch: 5000, bag: 2500, activewear: 1500 },
  CAD: { top: 40, bottom: 60, one_piece: 80, outerwear: 150, ethnic_top: 60, ethnic_bottom: 45, ethnic_set: 120, drape: 120, footwear: 110, accessory: 35, jewellery: 45, watch: 200, bag: 80, activewear: 50 },
};

export function typicalPrice(group: CategoryGroup, currency: string | null | undefined): number | null {
  const table = currency === "INR" || currency === "CAD" ? TYPICAL_PRICE[currency] : null;
  return table ? table[group] : null;
}

/** Highest price worth showing for a category: twice the typical price, never above what's left this month. */
export function priceCap(group: CategoryGroup, currency: "INR" | "CAD", remaining: number | null): number {
  const t = TYPICAL_PRICE[currency][group] * 2;
  return remaining != null && remaining > 0 ? Math.min(t, remaining) : t;
}

// ───────────── the brief ─────────────

export type BriefNeed = { label: string; categoryGroup: CategoryGroup; color?: string; looks?: number };
/** A kind of piece they own and wear most ("t-shirt"), the colours they have it in, and a flattering colour they don't. */
export type BriefStaple = { category: string; categoryGroup: CategoryGroup; owned: number; colors: string[]; tryColor?: string };

export type BriefInput = {
  store: { name: string; domain: string; currency: "INR" | "CAD" };
  frame: BodyFrame;
  /** The written taste profile (garment preferences in prose). Trimmed to 400 characters. */
  tasteProfile: string;
  /** Brands they own or wishlist, most worn first: big marketplaces should look for these or comparable labels. */
  brands?: string[];
  suit: Suit;
  sizes: string[];
  /** Top wardrobe gaps, most useful first. */
  needs: BriefNeed[];
  /** What they wear most: more of these (new colours, new cuts) expand the wardrobe they actually live in. */
  staples?: BriefStaple[];
  occasions: string[];
  /** Fits the owner wears most ("slim", "relaxed"). */
  fits: string[];
  /** Budget left this month in the store's currency; null = no budget set. */
  remaining: number | null;
  /** Things the owner said "Not for me" to, as "colour category". */
  avoid: string[];
  maxProducts: number;
  /** Effective "Include Indian wear". false: ask for Western pieces only. */
  indianWear?: boolean;
  /** What the owner says they're looking for right now: the top priority when present. */
  intent?: ShopIntent | null;
};

export type SearchBrief = { system: string; prompt: string; queries: string[] };

const audience = (f: BodyFrame) => (f === "masculine" ? "men's" : f === "feminine" ? "women's" : "men's or women's");

/**
 * Suggested search queries, alternating what they wear most (best sellers, in a colour they don't own yet) with the
 * top wardrobe gaps, each with colour, audience and price cap.
 */
export function buildQueries(input: BriefInput, max = 4): string[] {
  const aud = audience(input.frame);
  const fit = input.fits[0] ? `${input.fits[0]} fit ` : "";
  const cur = input.store.currency;
  const fromNeed = (n: BriefNeed) => {
    const colour = n.color ?? input.suit.names[0];
    return `${aud} ${colour} ${fit}${n.label.toLowerCase().replace(new RegExp(`^${colour}\\s+`, "i"), "")} under ${formatMoney(priceCap(n.categoryGroup, cur, input.remaining), cur)}`;
  };
  const fromStaple = (s: BriefStaple) => `${aud} best selling ${s.tryColor ?? input.suit.names[0] ?? ""} ${fit}${s.category.toLowerCase()} under ${formatMoney(priceCap(s.categoryGroup, cur, input.remaining), cur)}`;
  const staples = (input.staples ?? []).map(fromStaple);
  const needs = (input.needs.length ? input.needs : [{ label: "everyday shirt", categoryGroup: "top" as CategoryGroup }]).map(fromNeed);
  // What they asked for comes first: one search per kind of piece, in the first colour they named (else a suiting one).
  const it = input.intent;
  const asked = (it?.wants ?? []).slice(0, 3).map((w) => {
    const colour = it?.colors[0]?.name ?? "";
    const capAt = it?.maxPrice ?? priceCap(w.categoryGroup, cur, input.remaining);
    return `${aud} best selling ${colour} ${fit}${w.label} under ${formatMoney(capAt, cur)}`;
  });
  const out: string[] = asked.slice(0, Math.max(max - 1, 1));
  if (it && !it.wants.length && it.text) out.push(`${aud} ${it.text.slice(0, 80)}`);
  // A brand they buy, in the kind of piece they wear most: on a multi-brand store (Myntra, Ajio) this finds the labels
  // they trust instead of the cheapest listings; on a single-brand store it simply finds nothing extra.
  const topBrand = input.brands?.[0];
  if (topBrand && out.length < max) {
    const kind = input.staples?.[0]?.category ?? input.needs[0]?.label ?? "shirt";
    out.push(`${topBrand} ${aud} ${kind.toLowerCase()}`);
  }
  for (let i = 0; out.length < max && (i < staples.length || i < needs.length); i++) {
    if (i < staples.length && out.length < max) out.push(staples[i]);
    if (i < needs.length && out.length < max) out.push(needs[i]);
  }
  return out.map((q) => q.replace(/\s+/g, " ").trim());
}

export const SEARCH_SYSTEM = `You research products for a personal wardrobe app. You search one online store and return product detail pages only.
Rules:
- Use only URLs that appear in your search results. Never invent, shorten or guess a URL.
- Only product detail pages for a single item. No category, search, listing, brand or sale pages.
- Prefer items that are in stock, popular (best sellers, well reviewed) and fairly priced; discounted items are welcome.
- Report the price and the list price (compare-at price or MRP) exactly as the result shows them; use null when you don't know.
- Answer with JSON only, in a \`\`\`json block, matching the requested shape.`;

/** The full brief. Plain data; nothing here identifies the owner. */
export function buildBrief(input: BriefInput): SearchBrief {
  const cur = input.store.currency;
  const queries = buildQueries(input);
  const taste = input.tasteProfile.replace(/\s+/g, " ").trim().slice(0, 400);
  const it = input.intent;
  const summary = it ? intentSummary(it) : "";
  const lines = [
    `Store: ${input.store.name} (${input.store.domain}). Prices in ${cur}${cur === "INR" ? " (India site)" : " (Canada site)"}.`,
    it ? `TOP PRIORITY. The shopper says what they're looking for: "${it.text.replace(/"/g, "'")}"${summary ? ` (${summary})` : ""}. Most products should be exactly that; use the notes below to choose which ones.` : null,
    `Shopper: ${audience(input.frame)} clothing.${input.sizes.length ? ` Sizes: ${input.sizes.join(", ")}.` : ""}`,
    input.indianWear === false ? "Western clothing only (no kurtas, sarees or other Indian wear)." : null,
    `Colours that suit them: ${input.suit.names.join(", ")}.`,
    input.fits.length ? `Fits they wear: ${input.fits.slice(0, 3).join(", ")}.` : null,
    input.occasions.length ? `They dress for: ${input.occasions.slice(0, 4).join(", ")}.` : null,
    taste ? `Taste notes: ${taste}` : null,
    input.brands?.length ? `Brands they buy: ${input.brands.slice(0, 10).join(", ")}. On a multi-brand store, choose these or labels of the same quality and price; no unbranded, no-name or plus-size listings, and no women's listings.` : null,
    input.avoid.length ? `They don't want: ${input.avoid.slice(0, 8).join(", ")}.` : null,
    ...(input.staples?.length
      ? [
          "What they wear most. More of these are welcome, in colours or cuts they don't have yet:",
          ...input.staples.map((s) => `- ${s.category} (owns ${s.owned}${s.colors.length ? `, in ${s.colors.slice(0, 4).join(", ")}` : ""})${s.tryColor ? `; try ${s.tryColor}` : ""}, under ${formatMoney(priceCap(s.categoryGroup, cur, input.remaining), cur)}`),
        ]
      : []),
    "Gaps worth filling, most useful first:",
    ...input.needs.slice(0, 5).map((n, i) => `${i + 1}. ${n.label} (${n.categoryGroup.replace(/_/g, " ")}), under ${formatMoney(priceCap(n.categoryGroup, cur, input.remaining), cur)}`),
    it
      ? "After what they asked for, fill any remaining slots with the pieces they wear most and the gaps. Favour popular, best-selling items."
      : "Mix both: about half the products should be the pieces they wear most, the rest gap fillers. Favour popular, best-selling items.",
    input.remaining != null ? `Budget left this month: ${formatMoney(input.remaining, cur)}. Nothing above that.` : null,
    `Suggested searches: ${queries.map((q) => `"${q}"`).join("; ")}.`,
    "",
    `Find up to ${input.maxProducts} products. Answer with this JSON shape:`,
    `{"products":[{"url":"https://...","name":"","brand":"","price":0,"mrp":null,"currency":"${cur}","image":null,"categoryGroup":"top","category":"overshirt","color":{"name":"navy","hex":"#1F2A44"},"formality":3,"warmth":2,"occasions":["casual"],"need":"which need it fills"}]}`,
    `categoryGroup is one of: ${CATEGORY_GROUPS.join(", ")}. formality and warmth are 1 to 5.`,
  ];
  return { system: SEARCH_SYSTEM, prompt: lines.filter((l) => l != null).join("\n"), queries };
}

// ───────────── the answer ─────────────

const num = z.preprocess((v) => (typeof v === "string" ? Number(v.replace(/[^\d.]/g, "")) : v), z.number().positive().finite()).nullable().catch(null);
const clamp15 = z.preprocess((v) => (typeof v === "number" ? Math.min(5, Math.max(1, Math.round(v))) : 3), z.number()).catch(3);

export const SearchProductSchema = z.object({
  url: z.string().min(8).max(2000),
  name: z.string().max(300).catch(""),
  brand: z.string().max(120).nullable().optional().catch(null),
  price: num.optional(),
  mrp: num.optional(),
  currency: z.string().max(8).nullable().optional().catch(null),
  image: z.string().max(2000).nullable().optional().catch(null),
  categoryGroup: z.enum(CATEGORY_GROUPS).catch("top"),
  category: z.string().max(80).catch("item"),
  color: z.object({ name: z.string().max(40), hex: z.string().regex(/^#?[0-9a-f]{6}$/i) }).nullable().optional().catch(null),
  formality: clamp15.optional(),
  warmth: clamp15.optional(),
  occasions: z.array(z.string().max(30)).max(8).optional().catch([]),
  need: z.string().max(200).nullable().optional().catch(null),
});
export type SearchProduct = z.infer<typeof SearchProductSchema>;

export const SearchAnswerSchema = z.object({
  products: z.array(z.unknown()).max(30).transform((arr) => arr.flatMap((p) => {
    const r = SearchProductSchema.safeParse(p);
    return r.success ? [r.data] : [];
  })),
});
export type SearchAnswer = z.infer<typeof SearchAnswerSchema>;

/** Colour families of a hex, for scoring (re-exported for convenience). */
export const familyOf = (hex: string | null | undefined): ColorFamily | null => (hex ? colorFamily(hex.startsWith("#") ? hex : `#${hex}`) : null);
