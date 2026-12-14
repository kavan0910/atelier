/**
 * Discovery for one store (no DB; dependencies injected so tests run without network):
 *   1. one AI web search restricted to the store's domain, with the brief from ./query
 *   2. candidate URLs from the model's JSON answer, topped up with raw search result URLs
 *   3. each candidate page read through the SSRF-guarded fetcher (robots.txt respected, polite delay, short
 *      timeout) for the real name, image, price, MRP and stock
 *   4. out-of-stock and unverifiable items dropped; pages we can't read fall back to the search result's own
 *      title/price/image, marked "price not verified"
 */
import type { CategoryGroup, Color } from "@/lib/db/schema";
import type { WebSearchOptions, WebSearchResult } from "@/lib/ai/types";
import { normCurrency } from "@/lib/money/currency";
import { isOnDomain } from "./domain";
import { extractStoreProduct, type PageProduct } from "./extract";
import { SearchAnswerSchema, type SearchAnswer, type SearchBrief, type SearchProduct } from "./query";
import { mergeResults } from "./merge";
import type { PickCandidate } from "./rank";

export type DiscoverDeps = {
  search: (o: WebSearchOptions<SearchAnswer>) => Promise<WebSearchResult<SearchAnswer>>;
  /** Fetch a page's HTML (SSRF-guarded in production). Throws on HTTP errors / timeouts. */
  fetchPage: (url: string) => Promise<{ html: string; finalUrl: string }>;
  /** robots.txt verdict for this URL, and the crawl delay to respect (seconds, may be null). */
  robots: (url: string) => Promise<{ allowed: boolean; crawlDelaySec: number | null }>;
  sleep: (ms: number) => Promise<void>;
  /** Search engines sometimes answer with redirect links (Gemini grounding); turn them into the real page URL. */
  resolveUrl?: (url: string) => Promise<string | null>;
  /** The store's public Shopify catalogue, when it has one (see ./shopify). Free: tried before the AI search. */
  /** wide: read more of the catalogue (the owner asked for something specific); prefer: product titles to read first. */
  catalog?: (domain: string, opts?: { wide?: boolean; prefer?: (title: string) => boolean; currency?: "INR" | "CAD"; collection?: string }) => Promise<StoreCatalog | "throttled" | null>;
};

/**
 * A Shopify store's catalogue, its own currency and the origin product URLs live on. Either the products themselves
 * (/products.json) or, when that feed is throttled, the newest product URLs from the store's own sitemap (their
 * pages are then read one by one for price and stock).
 */
export type StoreCatalog =
  | { products: import("./shopify").ShopifyProduct[]; currency: "INR" | "CAD"; origin: string; bestSelling?: boolean }
  | { pages: { url: string; title: string }[]; currency: "INR" | "CAD"; origin: string };

export type DiscoverOptions = {
  store: { domain: string; currency: string };
  brief: SearchBrief;
  maxSearches: number;
  maxPages: number;
  /** Minimum delay between two page reads on the store (ms). */
  delayMs?: number;
  maxCandidates?: number;
};

export type DiscoverResult = {
  status: "ok" | "blocked" | "no_results";
  candidates: PickCandidate[];
  searches: number;
  pagesRead: number;
  pagesBlocked: number;
  dropped: { url: string; why: "out_of_stock" | "unverifiable" | "off_domain" }[];
};

const TRACKING = /^(utm_|gclid|fbclid|ref|refid|src|sp|srsltid)/i;

/** Canonical form for dedup: https, no hash, no tracking params, no trailing slash. */
export function canonicalUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    u.protocol = "https:";
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    u.hostname = u.hostname.toLowerCase();
    if (u.pathname.length > 1 && u.pathname.endsWith("/")) u.pathname = u.pathname.replace(/\/+$/, "");
    return u.toString();
  } catch {
    return null;
  }
}

/** Listing / search / category pages are not products. */
export function looksLikeListing(url: string): boolean {
  try {
    const u = new URL(url);
    const p = u.pathname.toLowerCase();
    if (p === "/" || p === "") return true;
    if (/\/(search|s|c|category|categories|collections?|shop|brands?|sale|offers?|list|catalog|cart|login|account)(\/|$)/.test(p) && !/\/(p|product|products|dp|buy)\//.test(p)) return true;
    if (u.searchParams.has("q") || u.searchParams.has("rawQuery")) return true;
    // One path segment with no product id ("/men-shirts", "/sale") is a category page on most stores.
    const segs = p.split("/").filter(Boolean);
    if (segs.length === 1 && !/\d{3,}/.test(segs[0])) return true;
    return false;
  } catch {
    return true;
  }
}

// Whole words where a bare substring misleads: "short sleeve tee" isn't shorts, "bootcut jeans" aren't boots,
// "baggy" isn't a bag, "spring"/"string" aren't rings, a "Watchtower tee" isn't a watch.
const GROUP_WORDS: [RegExp, CategoryGroup, string][] = [
  [/kurta set|kurta pyjama|salwar suit|sherwani/i, "ethnic_set", "kurta set"],
  [/kurta|kurti/i, "ethnic_top", "kurta"],
  [/saree|\bsari\b/i, "drape", "saree"],
  [/blazer|jacket|\b\w*coat\b|overshirt|shacket|parka/i, "outerwear", "jacket"],
  [/sneaker|\bshoes?\b|loafer|\bboots?\b|sandal|\bheels?\b|jutti|mojari|\bderby\b|oxford shoe/i, "footwear", "shoes"],
  [/\bjeans?\b|trouser|chino|\bpants?\b|\bshorts\b|skirt|jogger|cargos?\b/i, "bottom", "trousers"],
  [/\bdress(es)?\b(?!\s*(shirt|pant|trouser|shoe))|jumpsuit|co-?ord/i, "one_piece", "dress"],
  [/\bwatch(es)?\b/i, "watch", "watch"],
  [/\bbags?\b|\btote|backpack|clutch/i, "bag", "bag"],
  [/earring|necklace|\brings?\b|bracelet|jhumka/i, "jewellery", "jewellery"],
  [/\bbelts?\b|\bcaps?\b|\bhats?\b|scarf|scarves|bandanas?|\bstoles?\b|mufflers?|pocket squares?|sunglass|\bties?\b/i, "accessory", "accessory"],
  [/shirt|\btees?\b|t-shirt|\bpolos?\b|\btops?\b|sweater|hoodie|cardigan|blouse/i, "top", "shirt"],
];

export function guessGroup(name: string): { categoryGroup: CategoryGroup; category: string } | null {
  for (const [re, group, cat] of GROUP_WORDS) {
    const m = re.exec(name);
    if (m) return { categoryGroup: group, category: m[0].toLowerCase().replace(/sses$/, "ss").replace(/(?<!s)s$/, "") || cat };
  }
  return null;
}

const COLOUR_HEX: Record<string, string> = {
  black: "#16161A", white: "#F5F3EE", ivory: "#F2EBDD", cream: "#EEE3CC", beige: "#D2BF9E", camel: "#B08454", tan: "#B5835A", brown: "#5A3A22",
  grey: "#8D8D8D", gray: "#8D8D8D", charcoal: "#3A3B3E", navy: "#1F2A44", blue: "#3B6FB6", indigo: "#22304D", teal: "#1F6F6F", green: "#2F6B3B",
  olive: "#5B5E2E", sage: "#9CAF88", emerald: "#0F6B4F", mint: "#A8D5BA", yellow: "#D9A821", mustard: "#C9971C", orange: "#D06A22", rust: "#A4471E",
  red: "#B3202A", maroon: "#7A1F2B", burgundy: "#6D1A2A", pink: "#E79BB3", peach: "#F0B48F", coral: "#EE7B62", purple: "#6A3D8F", lavender: "#B9A6D6",
  khaki: "#A89B6E", denim: "#4A6B8F", cobalt: "#2450A8", rose: "#D28A94",
};

export function guessColor(text: string): Color | null {
  const lower = text.toLowerCase();
  for (const [name, hex] of Object.entries(COLOUR_HEX)) if (new RegExp(`\\b${name}\\b`).test(lower)) return { name, hex };
  return null;
}

/** Every colour named in the text, in the order they appear ("navy or olive tees" → navy, olive). */
export function guessColors(text: string): Color[] {
  const lower = text.toLowerCase();
  const hits: { at: number; c: Color }[] = [];
  for (const [name, hex] of Object.entries(COLOUR_HEX)) {
    const m = new RegExp(`\\b${name}\\b`).exec(lower);
    if (m) hits.push({ at: m.index, c: { name: name === "gray" ? "grey" : name, hex } });
  }
  return hits.sort((a, b) => a.at - b.at).map((h) => h.c).filter((c, i, all) => all.findIndex((x) => x.name === c.name) === i);
}

export type Seed = { url: string; product: SearchProduct | null; title: string };

/** Candidates in priority order: the model's products, then raw search results. Deduped, on-domain, not listings. */
export function collectSeeds(res: WebSearchResult<SearchAnswer>, domain: string, max: number): { seeds: Seed[]; offDomain: string[] } {
  const seen = new Set<string>(), seeds: Seed[] = [], offDomain: string[] = [];
  const add = (raw: string, product: SearchProduct | null, title: string) => {
    const url = canonicalUrl(raw);
    if (!url) return;
    if (!isOnDomain(url, domain)) {
      offDomain.push(url);
      return;
    }
    if (seen.has(url) || looksLikeListing(url) || seeds.length >= max) return;
    seen.add(url);
    seeds.push({ url, product, title });
  };
  for (const p of res.data?.products ?? []) add(p.url, p, p.name);
  for (const s of res.sources) add(s.url, null, s.title);
  return { seeds, offDomain };
}

function toCandidate(seed: Seed, page: PageProduct | null, storeCurrency: string): PickCandidate | null {
  const p = seed.product;
  const name = (page?.name ?? p?.name ?? seed.title ?? "").replace(/\s*[|:-]\s*(buy|shop).*$/i, "").trim();
  if (!name) return null;
  const verified = page?.price != null;
  const price = page?.price ?? p?.price ?? null;
  if (price == null) return null; // nothing to show on a ticket
  const guessed = guessGroup(`${p?.category ?? ""} ${name}`);
  const categoryGroup = p?.categoryGroup && (p.category || !guessed) ? p.categoryGroup : guessed?.categoryGroup ?? p?.categoryGroup ?? "top";
  const category = p?.category && p.category !== "item" ? p.category : guessed?.category ?? "item";
  const hex = p?.color?.hex ? (p.color.hex.startsWith("#") ? p.color.hex : `#${p.color.hex}`) : null;
  const color = p?.color && hex ? { name: p.color.name, hex } : guessColor(name);
  const mrpRaw = verified ? page?.mrp ?? null : p?.mrp ?? null;
  const image = page?.image ?? (p?.image && /^https:\/\//.test(p.image) ? p.image : null);
  return {
    url: seed.url,
    name: name.slice(0, 160),
    brand: page?.brand ?? p?.brand ?? null,
    image,
    price,
    mrp: mrpRaw != null && mrpRaw > price ? mrpRaw : null,
    currency: normCurrency(verified ? page?.currency : p?.currency) ?? storeCurrency,
    priceVerified: verified,
    categoryGroup,
    category,
    colors: color ? [color] : [],
    formality: p?.formality ?? 3,
    warmth: p?.warmth ?? 3,
    occasions: p?.occasions ?? [],
  };
}

/** One short, direct search for a suggested query (Gemini reliably grounds a plain "search for X"). */
export function querySearchPrompt(domain: string, query: string): string {
  return `Search Google for: site:${domain} ${query}
Then list every single-product page in the results (up to 10) as JSON only:
{"products":[{"url":"…","name":"…","price":1299,"mrp":1999,"currency":"INR","image":"https://…","categoryGroup":"top","category":"shirt"}]}
Only URLs that appear in the search results; skip category, search and sale pages; price, mrp and image only if the result shows them.`;
}

export async function discoverStore(opts: DiscoverOptions, deps: DiscoverDeps): Promise<DiscoverResult> {
  const { store, brief } = opts;
  // The full brief (needs, sizes, budget, taste) plus a few short searches for the suggested queries, in parallel.
  // A long brief alone often comes back without any real search; the short ones add grounded product pages.
  const extra = brief.queries.slice(0, Math.max(0, Math.min(3, opts.maxSearches - 1)));
  const results = await Promise.all([
    deps.search({ task: "shop", system: brief.system, prompt: brief.prompt, domains: [store.domain], maxSearches: opts.maxSearches, schema: SearchAnswerSchema, maxTokens: 6000 }),
    ...extra.map((q) =>
      deps
        .search({ task: "shop", system: brief.system, prompt: querySearchPrompt(store.domain, q), domains: [store.domain], maxSearches: 1, schema: SearchAnswerSchema, maxTokens: 3000 })
        .catch(() => null),
    ),
  ]);
  const res = extra.length ? await mergeResults(results, deps.resolveUrl) : results[0]!;
  const { seeds } = collectSeeds(res, store.domain, opts.maxCandidates ?? 16);
  return { ...(await readSeeds(seeds, store, deps, { maxPages: opts.maxPages, delayMs: opts.delayMs })), searches: res.searches };
}

/**
 * Read candidate product pages (robots.txt respected, polite delay, short timeout) into pick candidates. Shared by
 * the AI search path and the Shopify sitemap path (product URLs listed by the store itself).
 */
export async function readSeeds(
  seeds: readonly Seed[],
  store: { domain: string; currency: string },
  deps: Pick<DiscoverDeps, "fetchPage" | "robots" | "sleep">,
  opts: { maxPages: number; delayMs?: number },
): Promise<Omit<DiscoverResult, "searches">> {
  const out: Omit<DiscoverResult, "searches"> = { status: "ok", candidates: [], pagesRead: 0, pagesBlocked: 0, dropped: [] };
  const delay = opts.delayMs ?? 2500;
  let attempts = 0;

  for (const seed of seeds) {
    let page: PageProduct | null = null;
    if (attempts < opts.maxPages) {
      attempts++;
      try {
        const r = await deps.robots(seed.url);
        if (!r.allowed) throw new Error("robots");
        if (attempts > 1) await deps.sleep(Math.max(delay, Math.min(r.crawlDelaySec ?? 0, 10) * 1000));
        const { html, finalUrl } = await deps.fetchPage(seed.url);
        if (!isOnDomain(finalUrl, store.domain)) throw new Error("redirected off the store");
        const read = extractStoreProduct(html, finalUrl);
        if (read.inStock === false) {
          out.pagesRead++;
          out.dropped.push({ url: seed.url, why: "out_of_stock" });
          continue;
        }
        // No price means a bot wall, a consent page or an empty app shell: treat it as unread.
        if (read.price == null) throw new Error("no price on the page");
        page = read;
        out.pagesRead++;
      } catch {
        out.pagesBlocked++;
        page = null;
      }
    }
    const cand = toCandidate(seed, page, store.currency);
    if (!cand) {
      out.dropped.push({ url: seed.url, why: "unverifiable" });
      continue;
    }
    out.candidates.push(cand);
  }
  if (!out.candidates.length) out.status = attempts > 0 && out.pagesRead === 0 && out.pagesBlocked > 0 ? "blocked" : "no_results";
  else if (attempts > 0 && out.pagesRead === 0) out.status = "blocked";
  return out;
}
