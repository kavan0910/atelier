/**
 * Product-link ingestion helpers: guarded fetching and metadata extraction (JSON-LD Product → OpenGraph → <title>).
 */
import * as cheerio from "cheerio";
import { checkUrl, UnsafeUrlError } from "./url-safety";

export type ProductMeta = {
  name: string | null;
  brand: string | null;
  image: string | null;
  price: number | null;
  currency: string | null;
  description: string | null;
  /** List price before discount (MRP), when the page states one. Optional so older callers keep working. */
  listPrice?: number | null;
  /** true = in stock, false = sold out, null/undefined = the page doesn't say. */
  inStock?: boolean | null;
};

/** schema.org availability → in stock? ("https://schema.org/InStock", "OutOfStock", "instock", "out of stock"). */
export function parseAvailability(v: unknown): boolean | null {
  if (typeof v !== "string" || !v.trim()) return null;
  const s = v.replace(/^.*[/#]/, "").replace(/[\s_-]/g, "").toLowerCase();
  if (/^(instock|limitedavailability|onlineonly|instoreonly|preorder|presale|backorder|available)$/.test(s)) return true;
  if (/^(outofstock|soldout|discontinued|unavailable)$/.test(s)) return false;
  return null;
}

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Obj = { [k: string]: Json };

const isObj = (v: Json | undefined): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: Json | undefined): string | null => {
  if (typeof v === "string") return v.trim() || null;
  if (typeof v === "number") return String(v);
  return null;
};

/** "₹1,299.00" → 1299, "1.299,00" → 1299, "49" → 49. */
export function parsePrice(v: Json | undefined): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? v : null;
  if (typeof v !== "string") return null;
  let s = v.replace(/[^\d.,]/g, "");
  if (!s) return null;
  const lastComma = s.lastIndexOf(","), lastDot = s.lastIndexOf(".");
  if (lastComma > lastDot && s.length - lastComma - 1 === 2) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = parseFloat(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function typesOf(o: Obj): string[] {
  const t = o["@type"];
  return (Array.isArray(t) ? t : [t]).filter((x): x is string => typeof x === "string").map((x) => x.replace(/^.*[/#]/, ""));
}

function collectNodes(v: Json, out: Obj[] = [], depth = 0): Obj[] {
  if (depth > 6 || v == null) return out;
  if (Array.isArray(v)) v.forEach((x) => collectNodes(x, out, depth + 1));
  else if (isObj(v)) {
    out.push(v);
    if (v["@graph"]) collectNodes(v["@graph"], out, depth + 1);
    if (v["mainEntity"]) collectNodes(v["mainEntity"], out, depth + 1);
  }
  return out;
}

function firstImage(v: Json | undefined): string | null {
  if (typeof v === "string") return v.trim() || null;
  if (Array.isArray(v)) {
    for (const x of v) {
      const r = firstImage(x);
      if (r) return r;
    }
    return null;
  }
  if (isObj(v)) return str(v.url) ?? str(v.contentUrl) ?? str(v["@id"]);
  return null;
}

function brandName(v: Json | undefined): string | null {
  if (typeof v === "string") return v.trim() || null;
  if (Array.isArray(v)) return brandName(v[0]);
  if (isObj(v)) return str(v.name);
  return null;
}

type OfferPrice = { price: number | null; currency: string | null; listPrice: number | null; inStock: boolean | null };

function offerPrice(v: Json | undefined): OfferPrice {
  const offers = Array.isArray(v) ? v : v ? [v] : [];
  for (const o of offers) {
    if (!isObj(o)) continue;
    const specs = (Array.isArray(o.priceSpecification) ? o.priceSpecification : [o.priceSpecification]).filter(isObj);
    const isList = (x: Obj) => /listprice|strikethrough|msrp/i.test(String(x.priceType ?? ""));
    const specObj = specs.find((x) => !isList(x)) ?? specs[0];
    const listSpec = specs.find(isList);
    const price = parsePrice(o.price) ?? parsePrice(o.lowPrice) ?? parsePrice(specObj?.price);
    const currency = str(o.priceCurrency) ?? str(specObj?.priceCurrency);
    if (price != null) {
      const listPrice = parsePrice(listSpec?.price);
      return { price, currency: currency?.toUpperCase() ?? null, listPrice: listPrice != null && listPrice > price ? listPrice : null, inStock: parseAvailability(o.availability) };
    }
    if (o.offers) {
      const nested = offerPrice(o.offers);
      if (nested.price != null) return nested;
    }
  }
  return { price: null, currency: null, listPrice: null, inStock: null };
}

function absolutise(u: string | null, base: string): string | null {
  if (!u) return null;
  try {
    const abs = new URL(u.startsWith("//") ? `https:${u}` : u, base);
    return abs.protocol === "http:" || abs.protocol === "https:" ? abs.toString() : null;
  } catch {
    return null;
  }
}

export function extractProductMeta(html: string, pageUrl: string): ProductMeta {
  const $ = cheerio.load(html);
  const meta: ProductMeta = { name: null, brand: null, image: null, price: null, currency: null, description: null, listPrice: null, inStock: null };

  // 1) JSON-LD
  $('script[type="application/ld+json"]').each((_, el) => {
    if (meta.name && meta.image && meta.price != null) return;
    const raw = $(el).contents().text().trim();
    if (!raw) return;
    let parsed: Json;
    try {
      parsed = JSON.parse(raw.replace(/^\s*<!--|-->\s*$/g, ""));
    } catch {
      return;
    }
    for (const node of collectNodes(parsed)) {
      const types = typesOf(node);
      if (!types.some((t) => t === "Product" || t === "ProductGroup" || t === "IndividualProduct")) continue;
      meta.name ??= str(node.name);
      meta.brand ??= brandName(node.brand) ?? brandName(node.manufacturer);
      // Some stores (Gap, Old Navy) put the photos on each offer (one per colour) instead of the product.
      meta.image ??= firstImage(node.image) ?? firstImage((Array.isArray(node.offers) ? node.offers : [node.offers]).filter(isObj).map((o) => o.image ?? null));
      meta.description ??= str(node.description);
      if (meta.price == null) {
        let p = offerPrice(node.offers);
        if (p.price == null && Array.isArray(node.hasVariant)) {
          for (const v of node.hasVariant) if (isObj(v) && p.price == null) p = offerPrice(v.offers);
        }
        meta.price = p.price;
        meta.currency ??= p.currency;
        meta.listPrice ??= p.listPrice;
        meta.inStock ??= p.inStock;
      }
    }
  });

  // 2) OpenGraph / product meta tags / microdata
  const m = (sel: string) => $(sel).first().attr("content")?.trim() || null;
  meta.name ??= m('meta[property="og:title"]') ?? m('meta[name="twitter:title"]') ?? m('meta[itemprop="name"]');
  meta.image ??= m('meta[property="og:image:secure_url"]') ?? m('meta[property="og:image"]') ?? m('meta[name="twitter:image"]') ?? m('meta[itemprop="image"]') ?? ($('link[rel="image_src"]').attr("href") || null);
  meta.brand ??= m('meta[property="product:brand"]') ?? m('meta[property="og:brand"]') ?? m('meta[itemprop="brand"]');
  if (meta.price == null) {
    meta.price = parsePrice(m('meta[property="product:price:amount"]') ?? m('meta[property="og:price:amount"]') ?? m('meta[itemprop="price"]') ?? $('[itemprop="price"]').first().attr("content") ?? undefined);
    meta.currency ??= (m('meta[property="product:price:currency"]') ?? m('meta[property="og:price:currency"]') ?? m('meta[itemprop="priceCurrency"]'))?.toUpperCase() ?? null;
  }
  meta.description ??= m('meta[property="og:description"]') ?? m('meta[name="description"]');
  if (meta.listPrice == null && meta.price != null) {
    const list = parsePrice(m('meta[property="product:original_price:amount"]') ?? m('meta[property="og:original_price:amount"]') ?? undefined);
    meta.listPrice = list != null && list > meta.price ? list : null;
  }
  meta.inStock ??= parseAvailability(m('meta[property="product:availability"]') ?? m('meta[property="og:availability"]') ?? $('[itemprop="availability"]').first().attr("href") ?? $('[itemprop="availability"]').first().attr("content"));
  meta.name ??= $("title").first().text().trim() || null;
  meta.brand ??= m('meta[property="og:site_name"]');

  // Optional fields are only present when the page states them, so existing callers see the same shape.
  if (meta.listPrice == null) delete meta.listPrice;
  if (meta.inStock == null) delete meta.inStock;
  meta.image = absolutise(meta.image, pageUrl);
  if (meta.name) meta.name = meta.name.replace(/\s+/g, " ").slice(0, 200);
  if (meta.description) meta.description = meta.description.replace(/\s+/g, " ").slice(0, 500);
  return meta;
}

function allImages(v: Json | undefined, out: string[]): void {
  if (typeof v === "string") {
    if (v.trim()) out.push(v.trim());
  } else if (Array.isArray(v)) for (const x of v) allImages(x, out);
  else if (isObj(v)) {
    const u = str(v.url) ?? str(v.contentUrl);
    if (u) out.push(u);
  }
}

/**
 * Every product photo the page lists, main image first: JSON-LD Product `image` (string, array or ImageObject,
 * including variants), then OpenGraph / Twitter images. Absolute https/http URLs only, deduped, at most `max`.
 */
export function extractProductImages(html: string, pageUrl: string, max = 8): string[] {
  const $ = cheerio.load(html);
  const raw: string[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    let parsed: Json;
    try {
      parsed = JSON.parse($(el).contents().text().trim().replace(/^\s*<!--|-->\s*$/g, ""));
    } catch {
      return;
    }
    for (const node of collectNodes(parsed)) {
      if (!typesOf(node).some((t) => t === "Product" || t === "ProductGroup" || t === "IndividualProduct")) continue;
      allImages(node.image, raw);
      for (const o of (Array.isArray(node.offers) ? node.offers : [node.offers]).filter(isObj).slice(0, 300)) allImages(o.image, raw); // one offer per size × colour; deduped below
      if (Array.isArray(node.hasVariant)) for (const v of node.hasVariant.slice(0, 4)) if (isObj(v)) allImages(v.image, raw);
    }
  });
  $('meta[property="og:image:secure_url"], meta[property="og:image"], meta[name="twitter:image"]').each((_, el) => {
    const c = $(el).attr("content")?.trim();
    if (c) raw.push(c);
  });
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of raw) {
    const abs = absolutise(r, pageUrl);
    if (!abs || seen.has(abs)) continue;
    seen.add(abs);
    out.push(abs);
    if (out.length >= max) break;
  }
  return out;
}

export const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export class FetchFailedError extends Error {}

/**
 * Fetch a public URL with SSRF checks on every redirect hop, a timeout, a byte cap and no cookies.
 */
export async function safeFetch(
  raw: string,
  opts: { maxBytes: number; timeoutMs?: number; accept?: string; maxRedirects?: number },
): Promise<{ body: Buffer; contentType: string; finalUrl: string }> {
  const { maxBytes, timeoutMs = 10_000, accept = "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8", maxRedirects = 5 } = opts;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  // Cookies set during this one fetch's redirect chain, sent back on the next hops (some stores, e.g. Gap/Old
  // Navy, set a cookie and redirect, and serve a "cookies required" page to clients that don't return it).
  // Never persisted and never shared between fetches.
  const jar: { domain: string; name: string; value: string }[] = [];
  const remember = (res: Response, host: string) => {
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const [pair, ...attrs] = line.split(";");
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim(), value = pair.slice(eq + 1).trim();
      const dom = attrs.map((a) => a.trim()).find((a) => /^domain=/i.test(a))?.slice(7).replace(/^\./, "").toLowerCase();
      const domain = dom && (host === dom || host.endsWith(`.${dom}`)) ? dom : host;
      const i = jar.findIndex((c) => c.domain === domain && c.name === name);
      if (i >= 0) jar[i].value = value;
      else if (jar.length < 50) jar.push({ domain, name, value });
    }
  };
  const cookieFor = (host: string) => jar.filter((c) => host === c.domain || host.endsWith(`.${c.domain}`)).map((c) => `${c.name}=${c.value}`).join("; ");
  try {
    let current = raw;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const url = await checkUrl(current);
      const cookie = cookieFor(url.hostname);
      const res = await fetch(url, {
        redirect: "manual",
        signal: controller.signal,
        credentials: "omit",
        cache: "no-store",
        headers: { "user-agent": BROWSER_UA, accept, "accept-language": "en-CA,en;q=0.9", ...(cookie ? { cookie } : {}) },
      });
      remember(res, url.hostname);
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        await res.body?.cancel();
        if (!loc) throw new FetchFailedError("The site redirected without a destination.");
        current = new URL(loc, url).toString();
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel();
        throw new FetchFailedError(`The site responded with ${res.status}.`);
      }
      const len = Number(res.headers.get("content-length") ?? 0);
      if (len > maxBytes) {
        await res.body?.cancel();
        throw new FetchFailedError("That page is too large to read.");
      }
      const chunks: Uint8Array[] = [];
      let total = 0;
      if (res.body) {
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel();
            throw new FetchFailedError("That page is too large to read.");
          }
          chunks.push(value);
        }
      }
      return { body: Buffer.concat(chunks), contentType: res.headers.get("content-type") ?? "", finalUrl: url.toString() };
    }
    throw new FetchFailedError("Too many redirects.");
  } catch (e) {
    if (e instanceof UnsafeUrlError || e instanceof FetchFailedError) throw e;
    if ((e as Error).name === "AbortError") throw new FetchFailedError("The site took too long to respond.");
    throw new FetchFailedError("Couldn't reach that site.");
  } finally {
    clearTimeout(timer);
  }
}
