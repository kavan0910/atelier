/**
 * "Is this it?": find the exact retail product a photographed piece is, on its brand's own online store (no DB;
 * dependencies injected so tests run without network or AI).
 *
 *   1. the brand's official store domain(s) for the owner's country (AI, DNS-checked by the caller's deps)
 *   2. one AI web search restricted to those domains, described from the piece's tags
 *   3. candidate product pages read through the SSRF-guarded fetcher (robots.txt respected) for the real name,
 *      price and every product photo; pages we can't read fall back to what the search returned
 *   4. the owner's photo compared with each candidate's main photo (vision), most likely match first
 *
 * The owner then picks one (or skips); see ./match-server.ts for applying it.
 */
import { z } from "zod";
import type { AiPart, WebSearchOptions, WebSearchResult } from "@/lib/ai/types";
import { SearchAnswerSchema, type SearchAnswer, type SearchProduct } from "@/lib/stores/query";
import { canonicalUrl, looksLikeListing } from "@/lib/stores/discover";
import { isOnDomain } from "@/lib/stores/domain";
import { extractStoreProduct } from "@/lib/stores/extract";
import { extractProductImages } from "./product";
import { mergeResults } from "@/lib/stores/merge";
export { mergeResults };

export type MatchItem = {
  name: string;
  brand: string | null;
  categoryGroup: string;
  category: string;
  subcategory?: string | null;
  colors: { name: string; hex: string }[];
  pattern?: string | null;
  fabric?: string | null;
  fit?: string | null;
};

export type MatchCandidate = {
  url: string;
  name: string;
  brand: string | null;
  /** Product photos from the page, main first (at least one). */
  images: string[];
  price: number | null;
  currency: string | null;
  inStock: boolean | null;
  /** 0..1 likelihood it is the same product (vision); null when ranking wasn't possible. */
  score: number | null;
  reason: string | null;
};

export type MatchStatus = "ok" | "no_brand" | "no_store" | "no_results" | "blocked";
export type MatchResult = { status: MatchStatus; stores: string[]; candidates: MatchCandidate[]; searches: number };

type ImagePart = Extract<AiPart, { type: "image" }>;

export type MatchDeps = {
  /** Official store domains for a brand, best first, already checked to exist (DNS / SSRF). */
  resolveStores: (brand: string, countries: string[]) => Promise<string[]>;
  search: (o: WebSearchOptions<SearchAnswer>) => Promise<WebSearchResult<SearchAnswer>>;
  /** Fetch a page's HTML (SSRF-guarded in production). Throws on HTTP errors / timeouts. */
  fetchPage: (url: string) => Promise<{ html: string; finalUrl: string }>;
  robots: (url: string) => Promise<{ allowed: boolean; crawlDelaySec: number | null }>;
  sleep: (ms: number) => Promise<void>;
  /** A candidate's photo, downscaled, for the vision comparison (null if it can't be fetched). */
  loadImage: (url: string) => Promise<ImagePart | null>;
  /** Search engines sometimes answer with redirect links (Gemini grounding); turn them into the real page URL. */
  resolveUrl?: (url: string) => Promise<string | null>;
  /** Vision: how likely each candidate photo is the same product as the owner's photo. Null on failure. */
  rank: (photo: ImagePart, candidates: { name: string; image: ImagePart }[]) => Promise<{ index: number; score: number; reason: string }[] | null>;
};

export type MatchOptions = {
  item: MatchItem;
  /** The owner's photo of the piece (cutout preferred), downscaled. */
  photo: ImagePart | null;
  /** Countries to shop in, most likely first, e.g. ["Canada", "India"]. */
  countries: string[];
  /** "men's" / "women's" / null. */
  department: string | null;
  maxSearches?: number;
  maxPages?: number;
  maxCandidates?: number;
  delayMs?: number;
};

const COUNTRY_BY_CURRENCY: Record<string, string> = { CAD: "Canada", INR: "India", USD: "United States", GBP: "United Kingdom", EUR: "Europe", AUD: "Australia" };

/** Countries to shop in, most likely first: the server's time zone, then the currencies the owner budgets in. */
export function countriesFor(currencies: string[], timeZone: string): string[] {
  const all = [...new Set(currencies.map((c) => COUNTRY_BY_CURRENCY[c.toUpperCase()]).filter(Boolean))];
  const local =
    /^Asia\/(Kolkata|Calcutta)$/.test(timeZone) ? "India"
    : /^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|St_Johns|Regina|Montreal)$/.test(timeZone) ? "Canada"
    : /^America\//.test(timeZone) ? (all.includes("Canada") ? "Canada" : "United States")
    : /^Europe\/London$/.test(timeZone) ? "United Kingdom"
    : null;
  return local ? [local, ...all.filter((c) => c !== local)] : all;
}

export const StoresAnswerSchema = z.object({
  stores: z
    .array(z.object({ domain: z.string().max(200), country: z.string().max(60).nullable().optional() }))
    .max(6)
    .catch([]),
});

export const STORES_SYSTEM = `You know fashion retail. Given a clothing brand and the shopper's countries, list the brand's OWN official online store domains where its products can be bought, best first: the store for the first country, then the main global store. Only the brand's own shops (e.g. oldnavy.gapcanada.ca, oldnavy.gap.com, ae.com, uniqlo.com/ca), never marketplaces or resellers (Amazon, Myntra, Zalando, eBay). Answer with bare host names, no paths. If you don't know the brand, answer with an empty list.`;

export function storesPrompt(brand: string, countries: string[]): string {
  return `Brand: ${brand}\nShopper's countries, most likely first: ${countries.length ? countries.join(", ") : "unknown"}\nReturn JSON {"stores":[{"domain":"…","country":"…"}]} with at most 3 stores.`;
}

/** "https://www.OldNavy.gapcanada.ca/browse?x" → "oldnavy.gapcanada.ca". Null for anything that isn't a public host. */
export function cleanDomain(raw: string): string | null {
  let s = raw.trim().toLowerCase();
  if (!s) return null;
  if (!/^[a-z]+:\/\//.test(s)) s = `https://${s}`;
  try {
    const host = new URL(s).hostname.replace(/^www\./, "");
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || /^\d+(\.\d+)+$/.test(host)) return null;
    if (/(^|\.)(amazon|ebay|myntra|zalando|ajio|flipkart|walmart|asos)\./.test(host)) return null;
    return host;
  } catch {
    return null;
  }
}

export const MATCH_SYSTEM = `You find the exact retail product that a shopper's photographed clothing item is, on the brand's own online store. You search the store and return product detail pages only (not category, search or editorial pages): the products that could be this exact item, most likely first. Prefer the same style even if the colour differs, and include sold-out or older pages when they match. Answer with JSON only.`;

export function describeItem(item: MatchItem, department: string | null): string {
  const colour = item.colors.map((c) => c.name).filter(Boolean).join(" and ");
  const bits = [
    item.name && `Item: ${item.name}`,
    `Type: ${[department, item.subcategory || item.category].filter(Boolean).join(" ")}`,
    colour && `Colour: ${colour}`,
    item.pattern && item.pattern !== "solid" && `Pattern/texture: ${item.pattern}`,
    item.fabric && `Fabric: ${item.fabric}`,
    item.fit && `Fit: ${item.fit}`,
  ];
  return bits.filter(Boolean).join("\n");
}

/** Store words for a texture tag ("ribbed" is usually sold as "textured" or "textured-stripe"). */
const TEXTURE_WORDS: [RegExp, string][] = [
  [/rib|stripe|ottoman|waffle|textur|pique|piqu|jacquard|knit/i, "textured"],
  [/check|plaid|tartan|gingham/i, "plaid"],
  [/print|floral|graphic|pattern/i, "printed"],
];
const textureWord = (pattern: string | null | undefined, name: string) => {
  const src = `${pattern ?? ""} ${name}`;
  for (const [re, w] of TEXTURE_WORDS) if (re.test(src)) return w;
  return "";
};

/** Concrete Google searches for the piece (Gemini only grounds when told exactly what to search for). */
export function matchQueries(item: MatchItem, department: string | null, stores: string[]): string[] {
  // The category leads ("polo"); a subcategory only when it refines it ("short-sleeve polo"), since taggers
  // sometimes put a texture there ("ribbed"), which would search for the wrong thing.
  const cat = (item.category || item.categoryGroup).toLowerCase();
  const sub = item.subcategory?.toLowerCase() ?? "";
  const type = sub && sub.includes(cat) ? sub : cat;
  const colour = item.colors[0]?.name?.toLowerCase().replace(/^(dark|light|deep|pale)\s+/, "") ?? "";
  const texture = textureWord(`${item.pattern ?? ""} ${sub}`, item.name);
  const dep = department ?? "";
  const q = (store: string, ...words: string[]) => `site:${store} ${[dep, ...words, type].join(" ")}`.replace(/\s+/g, " ").trim();
  const qs = [q(stores[0], texture), q(stores[0], colour), `site:${stores[0]} ${item.name}`, ...(stores[1] ? [q(stores[1], texture, colour)] : [])];
  return [...new Set(qs)];
}

export function matchPrompt(item: MatchItem, department: string | null, stores: string[]): string {
  const qs = matchQueries(item, department, stores);
  return `Search Google now, one search at a time:
${qs.map((q, i) => `${i + 1}. ${q}`).join("\n")}

The piece to identify (${item.brand ?? "unknown brand"}):
${describeItem(item, department)}

From the search results, pick the product pages (URLs of single products, not category pages) that could be this
exact piece, best match first, up to 8. Answer with JSON only:
{"products":[{"url":"https://…","name":"…","price":12.5,"currency":"CAD","image":"https://…"}]}
Price and image are optional.`;
}

/** One search: what to look up, then which results to report (product pages only). */
export function searchPrompt(query: string, item: MatchItem, department: string | null): string {
  return `Search Google for: ${query}
Then list EVERY single-product page in the results (up to 10), even if you're unsure it matches; the shopper is looking
for: ${[item.brand, department, item.name].filter(Boolean).join(" ")}. Answer with JSON only:
{"products":[{"url":"…","name":"…","price":12.5,"currency":"CAD","image":"https://…"}]}
Only URLs that appear in the search results; price and image are optional; skip category and search pages.`;
}

type Seed = { url: string; product: SearchProduct | null; title: string };

/** Listing pages, including the `…/category.do?cid=` / `search.do` style (Gap, Old Navy, Banana Republic). */
const isListing = (url: string) => looksLikeListing(url) || /\/(category|search|division|sale)\.do\b/i.test(new URL(url).pathname);

/** Candidate URLs, deduped and on one of the store domains, products before raw search results, listings dropped. */
export function seedsFrom(res: WebSearchResult<SearchAnswer>, stores: string[], max: number): Seed[] {
  const seen = new Set<string>();
  const out: Seed[] = [];
  const add = (raw: string, product: SearchProduct | null, title: string) => {
    const url = canonicalUrl(raw);
    if (!url || seen.has(url) || out.length >= max) return;
    if (!stores.some((d) => isOnDomain(url, d)) || isListing(url)) return;
    seen.add(url);
    out.push({ url, product, title });
  };
  for (const p of res.data?.products ?? []) add(p.url, p, p.name);
  for (const s of res.sources) add(s.url, null, s.title);
  return out;
}

const cleanName = (s: string) => s.replace(/\s*[|–-]\s*(buy|shop|old navy|gap|official).*$/i, "").replace(/\s+/g, " ").trim().slice(0, 160);

export async function findMatches(o: MatchOptions, deps: MatchDeps): Promise<MatchResult> {
  const brand = o.item.brand?.trim();
  if (!brand) return { status: "no_brand", stores: [], candidates: [], searches: 0 };
  const stores = (await deps.resolveStores(brand, o.countries)).slice(0, 2);
  if (!stores.length) return { status: "no_store", stores: [], candidates: [], searches: 0 };

  // One short, direct search per query, in parallel: Gemini reliably runs Google Search for a plain "search for X"
  // request, and often skips it for a long task description. A failed search just contributes nothing.
  const queries = matchQueries(o.item, o.department, stores).slice(0, o.maxSearches ?? 4);
  const results = await Promise.all(
    queries.map((q) =>
      deps
        .search({ task: "match", system: MATCH_SYSTEM, prompt: searchPrompt(q, o.item, o.department), domains: stores, maxSearches: 1, schema: SearchAnswerSchema, maxTokens: 3000 })
        .catch(() => null),
    ),
  );
  const res = await mergeResults(results, deps.resolveUrl);
  const seeds = seedsFrom(res, stores, o.maxCandidates ?? 10);
  const maxPages = o.maxPages ?? 8;
  const delay = o.delayMs ?? 400;
  let attempts = 0, read = 0, blocked = 0;
  const found: MatchCandidate[] = [];

  for (const seed of seeds) {
    let cand: MatchCandidate | null = null;
    if (attempts < maxPages) {
      attempts++;
      try {
        const r = await deps.robots(seed.url);
        if (!r.allowed) throw new Error("robots");
        if (attempts > 1) await deps.sleep(Math.max(delay, Math.min(r.crawlDelaySec ?? 0, 3) * 1000));
        const { html, finalUrl } = await deps.fetchPage(seed.url);
        if (!stores.some((d) => isOnDomain(finalUrl, d))) throw new Error("redirected off the store");
        const page = extractStoreProduct(html, finalUrl);
        const images = extractProductImages(html, finalUrl);
        if (page.image && !images.includes(page.image)) images.unshift(page.image);
        const name = cleanName(page.name ?? seed.product?.name ?? seed.title ?? "");
        if (!images.length || !name) throw new Error("not a product page");
        read++;
        cand = { url: finalUrl, name, brand: page.brand ?? brand, images: images.slice(0, 6), price: page.price, currency: page.currency, inStock: page.inStock, score: null, reason: null };
      } catch {
        blocked++;
      }
    }
    if (!cand) {
      const img = seed.product?.image && /^https:\/\//.test(seed.product.image) ? seed.product.image : null;
      const name = cleanName(seed.product?.name ?? seed.title ?? "");
      if (img && name) cand = { url: seed.url, name, brand, images: [img], price: seed.product?.price ?? null, currency: seed.product?.currency ?? null, inStock: null, score: null, reason: null };
    }
    // Same style in another colour often has its own URL; keep the first (best-ranked by the search).
    const sameStyle = (a: MatchCandidate, b: MatchCandidate) => a.url === b.url || a.name.toLowerCase() === b.name.toLowerCase();
    if (cand && !found.some((f) => sameStyle(f, cand))) found.push(cand);
  }

  if (!found.length) {
    return { status: attempts > 0 && read === 0 && blocked > 0 ? "blocked" : "no_results", stores, candidates: [], searches: res.searches };
  }

  // Vision ranking: the owner's photo against each candidate's main photo.
  if (o.photo) {
    const imgs = await Promise.all(found.map((c) => deps.loadImage(c.images[0]).catch(() => null)));
    const usable = found.map((c, i) => ({ c, img: imgs[i] })).filter((x): x is { c: MatchCandidate; img: ImagePart } => !!x.img);
    if (usable.length) {
      const ranked = await deps.rank(o.photo, usable.map((u) => ({ name: u.c.name, image: u.img }))).catch(() => null);
      for (const r of ranked ?? []) {
        const u = usable[r.index];
        if (u) {
          u.c.score = Math.max(0, Math.min(1, r.score));
          u.c.reason = r.reason?.slice(0, 160) || null;
        }
      }
    }
  }
  const order = new Map(found.map((c, i) => [c, i]));
  found.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || order.get(a)! - order.get(b)!);
  return { status: "ok", stores, candidates: found.slice(0, 6), searches: res.searches };
}

export const RankAnswerSchema = z.object({
  matches: z.array(z.object({ index: z.number().int().min(0), score: z.number().min(0).max(1), reason: z.string().max(200).catch("") })).max(12).catch([]),
});

export const RANK_SYSTEM = `You compare a shopper's own photo of a clothing item with product photos from the brand's online store and judge which product it is. The shopper's photo may be rotated, creased, on a bed or under warm light; judge the garment's construction, not the photo. Score each candidate 0..1 for "this is the exact same product": same style, collar/neckline, placket, sleeves, hem, knit or weave texture, and colour (0.9+ = clearly the same product and colour; ~0.6 = same style in a different colour; below 0.3 = a different style). Answer with JSON only.`;

export function rankParts(photo: ImagePart, candidates: { name: string; image: ImagePart }[]): AiPart[] {
  const parts: AiPart[] = [{ type: "text", text: "The shopper's photo:" }, photo];
  candidates.forEach((c, i) => parts.push({ type: "text", text: `Candidate ${i}: ${c.name}` }, c.image));
  parts.push({ type: "text", text: `Return {"matches":[{"index":0,"score":0.0,"reason":"short reason"}]} with one entry per candidate (indexes 0 to ${candidates.length - 1}).` });
  return parts;
}
