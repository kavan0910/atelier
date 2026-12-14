/**
 * Shopify catalogue (pure): many small and direct-to-consumer stores run on Shopify, which publishes the whole
 * catalogue as public JSON at /products.json (and the shop's currency at /cart.js). Reading it is free, needs no AI
 * search and gives real names, prices, compare-at prices, stock and images. Google rarely indexes these stores'
 * product pages deeply, so the AI web search often finds nothing on them ("no products matched").
 *
 * This module only turns that JSON into ranked-pick candidates; fetching (SSRF guard, robots.txt) is in ./service.
 */
import type { Frame } from "@/lib/money/gaps-core";
import { guessColor, guessGroup } from "./discover";
import type { PickCandidate } from "./rank";
import type { CategoryGroup } from "@/lib/db/schema";

export type ShopifyVariant = { price?: string | number | null; compare_at_price?: string | number | null; available?: boolean | null; title?: string | null };
export type ShopifyProduct = {
  title?: string | null;
  handle?: string | null;
  vendor?: string | null;
  product_type?: string | null;
  tags?: string[] | string | null;
  variants?: ShopifyVariant[] | null;
  images?: { src?: string | null }[] | null;
  options?: { name?: string | null; values?: string[] | null }[] | null;
};

/** Product sitemap URLs listed in a Shopify /sitemap.xml index (sitemap_products_1.xml…), same host only. */
export function productSitemaps(indexXml: string, origin: string): string[] {
  const out: string[] = [];
  for (const m of indexXml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
    const loc = m[1].replace(/&amp;/g, "&");
    try {
      // Shopify (sitemap_products_1.xml), WordPress/WooCommerce (wp-sitemap-posts-product-1.xml) and Yoast (product-sitemap.xml).
      if (new URL(loc).origin === origin && /(sitemap_products_\d+|wp-sitemap-posts-product-\d+|product-sitemap\d*)\.xml/i.test(loc)) out.push(loc);
    } catch {
      /* not a URL */
    }
  }
  return out;
}

/** Product pages from a Shopify product sitemap, newest change first: { url, title } (title from image:title). */
export function sitemapProducts(xml: string, origin: string, max = 12): { url: string; title: string }[] {
  const rows: { url: string; title: string; at: number }[] = [];
  for (const m of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const block = m[1];
    const loc = /<loc>\s*([^<\s]+)\s*<\/loc>/.exec(block)?.[1]?.replace(/&amp;/g, "&");
    if (!loc) continue;
    try {
      const u = new URL(loc);
      // Shopify /products/<handle>, WooCommerce /product/<slug>/.
      if (u.origin !== origin || !/\/products?\/[^/]+\/?$/.test(u.pathname)) continue;
    } catch {
      continue;
    }
    // The image title (Shopify), else the page's slug made readable ("lattafa-asad-edp" → "lattafa asad edp").
    const title =
      (/<image:title>\s*([\s\S]*?)\s*<\/image:title>/.exec(block)?.[1] ?? "").replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").trim() ||
      decodeURIComponent(new URL(loc).pathname.replace(/\/$/, "").split("/").pop() ?? "").replace(/[-_]+/g, " ");
    const at = Date.parse(/<lastmod>\s*([^<\s]+)\s*<\/lastmod>/.exec(block)?.[1] ?? "") || 0;
    rows.push({ url: loc, title, at });
  }
  return rows.sort((a, b) => b.at - a.at).slice(0, max).map(({ url, title }) => ({ url, title }));
}

/** The `products` array of a /products.json body, or null when it isn't a Shopify catalogue. */
export function parseCatalog(body: unknown): ShopifyProduct[] | null {
  if (!body || typeof body !== "object") return null;
  const products = (body as { products?: unknown }).products;
  return Array.isArray(products) ? (products as ShopifyProduct[]) : null;
}

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

const tagsOf = (p: ShopifyProduct): string[] => (Array.isArray(p.tags) ? p.tags : typeof p.tags === "string" ? p.tags.split(",") : []).map((t) => t.trim()).filter(Boolean);

// Department words, matched as whole words in the title, type and tags.
export const WOMEN = /\b(women|womens|women's|woman|womenswear|ladies|female|girls?)\b/i;
export const MEN = /\b(men|mens|men's|man|menswear|male|boys?)\b/i;
export const UNISEX = /\b(unisex|gender ?neutral|genderless|all genders?)\b/i;
// Not clothing.
export const NOT_APPAREL = /\b(gift ?cards?|e-?gift|vouchers?|stickers?|posters?|perfumes?|fragrances?|candles?|mugs?|phone cases?|keychains?|samples?|diar(y|ies)|notebooks?|journals?|planners?|stationery|ceramics?|tiles?|vases?|cushions?|coasters?|trays?|bowls?|plates?|tea sets?|coffee|room sprays?|diffusers?|home decor|bedsheets?|towels?|rugs?)\b/i;

// Children's clothing: never picked for an adult's wardrobe, whatever the department.
export const KIDS = /\b(kids?|kid's|kidswear|kids'? edition|children|children's|childrens|child|toddlers?|infants?|newborns?|babies|baby (?:boy|girl|grow|romper|onesie|set)s?|boys'|girls'|juniors?|\d{1,2}\s?-\s?\d{1,2}\s?(?:y|yrs|years|m|months))\b/i;
// Cuts that are womenswear even when the listing never says "women" ("Baby Tee" is a cropped, fitted women's tee).
// "Dress" only on its own: a dress shirt or dress trousers are menswear.
export const WOMEN_CUT = /\b(baby ?tees?|crop ?tops?|croptops?|cropped (?:tops?|tees?|t-shirts?)|bralettes?|bras?|blouses?|dress(?:es)?(?!\s*(?:shirts?|trousers?|pants|shoes|socks))|skirts?|skorts?|camisoles?|cami|bodysuits?|tube tops?|halter(?:neck)?|corsets?|sarees?|saris?|kurtis?|lehengas?|jumpsuits?|playsuits?|tankinis?|bikinis?|ladybird top)\b/i;

/** What a pick says about itself for the department check: its name and its product URL's slug. */
export function pickText(p: { name: string; url?: string | null }): string {
  let slug = "";
  try {
    slug = p.url ? decodeURIComponent(new URL(p.url).pathname).replace(/[-_/]+/g, " ") : "";
  } catch {
    /* not a URL */
  }
  return `${p.name} ${slug}`;
}

/**
 * Children's pieces never fit. Masculine wardrobes skip women-only pieces (said outright, or a womenswear cut) and
 * vice versa; unisex and untagged pieces stay.
 */
export function fitsDepartment(text: string, frame: Frame): boolean {
  if (KIDS.test(text)) return false;
  if (frame === "neutral") return true;
  const w = WOMEN.test(text), m = MEN.test(text);
  if (frame === "masculine") return !(w && !m) && !(WOMEN_CUT.test(text) && !m);
  return !(m && !w);
}

/**
 * In-stock clothing from a Shopify catalogue as pick candidates (newest first, as Shopify lists them). Price = the
 * cheapest available variant; MRP = its compare-at price when higher. Category and colour are guessed from the
 * product's own type, tags, title and option values.
 */
export function catalogCandidates(
  products: readonly ShopifyProduct[],
  opts: {
    origin: string;
    currency: string;
    frame: Frame;
    max?: number;
    bestSelling?: boolean;
    /** Non-clothing sections (fragrance, caps): which products belong, and what to call them. Replaces the clothing filter. */
    only?: { match: (text: string) => boolean; categoryGroup: CategoryGroup; category: string };
  },
): PickCandidate[] {
  const out: PickCandidate[] = [];
  const max = opts.max ?? 60;
  const n = products.length;
  for (const [idx, p] of products.entries()) {
    if (out.length >= max) break;
    const title = (p.title ?? "").trim();
    if (!title || !p.handle) continue;
    const tags = tagsOf(p);
    const text = `${title} ${p.product_type ?? ""} ${tags.join(" ")} ${p.handle.replace(/-/g, " ")}`;
    if (opts.only ? !opts.only.match(text) || !fitsDepartment(text, opts.frame) : NOT_APPAREL.test(text) || !fitsDepartment(text, opts.frame)) continue;
    const live = (p.variants ?? []).filter((v) => v.available !== false && num(v.price) != null);
    if (!live.length) continue; // sold out
    const cheapest = live.reduce((a, b) => (num(b.price)! < num(a.price)! ? b : a));
    const price = num(cheapest.price)!;
    const compare = num(cheapest.compare_at_price);
    // What the product's own name says first ("Bandhani Bandana" is an accessory even if the store tags it with shoes),
    // then its type and tags.
    const group = opts.only ? { categoryGroup: opts.only.categoryGroup, category: opts.only.category } : guessGroup(title) ?? guessGroup(`${p.product_type ?? ""} ${tags.join(" ")} ${title}`);
    if (!group) continue; // can't tell what it is: leave it out rather than guess
    const optionText = (p.options ?? []).flatMap((o) => (/(colou?r|shade)/i.test(o.name ?? "") ? o.values ?? [] : [])).join(" ");
    const color = guessColor(`${title} ${optionText} ${tags.join(" ")}`);
    const image = p.images?.find((i) => i.src && /^https?:\/\//.test(i.src))?.src?.replace(/^http:/, "https:") ?? null;
    out.push({
      url: `${opts.origin}/products/${encodeURIComponent(p.handle)}`,
      name: title.slice(0, 160),
      brand: p.vendor?.trim() || null,
      image,
      price,
      mrp: compare != null && compare > price ? compare : null,
      currency: opts.currency,
      priceVerified: true, // the store's own catalogue
      categoryGroup: group.categoryGroup,
      category: group.category,
      colors: color ? [color] : [],
      formality: 3,
      warmth: 3,
      occasions: [],
      // In best-seller order, position is popularity (1 = the store's top seller).
      popularity: opts.bestSelling ? 1 - idx / Math.max(n - 1, 1) : null,
    });
  }
  return out;
}
