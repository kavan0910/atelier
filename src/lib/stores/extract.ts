/**
 * Read a product page into the fields a pick needs (pure; fixtures in tests). Per-site extractors run first:
 * Myntra server-renders its product as JSON in `window.__myx = {...}` (`pdpData`), which carries the selling
 * price, MRP and size stock that the generic tags don't. Everything else goes through the generic extractor
 * (JSON-LD Product → OpenGraph/product meta → <title>).
 */
import { extractProductMeta, parsePrice } from "@/lib/wardrobe/product";

export type PageProduct = {
  name: string | null;
  brand: string | null;
  image: string | null;
  price: number | null;
  mrp: number | null;
  currency: string | null;
  /** null when the page doesn't say. */
  inStock: boolean | null;
  source: "myntra" | "embedded-json" | "generic";
};

type J = unknown;
const isObj = (v: J): v is Record<string, J> => !!v && typeof v === "object" && !Array.isArray(v);
const s = (v: J): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
const n = (v: J): number | null => (typeof v === "number" ? (Number.isFinite(v) && v > 0 ? v : null) : typeof v === "string" ? parsePrice(v) : null);

/** Text of the first `<script>` assignment `name = {...}` (balanced braces, strings respected). */
export function scriptJson(html: string, varPattern: RegExp): J | null {
  const m = varPattern.exec(html);
  if (!m) return null;
  let i = html.indexOf("{", m.index + m[0].length - 1);
  if (i < 0) return null;
  const start = i;
  let depth = 0, inStr: string | null = null, esc = false;
  for (; i < html.length; i++) {
    const c = html[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === inStr) inStr = null;
      continue;
    }
    if (c === '"' || c === "'") inStr = c;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      try {
        return JSON.parse(html.slice(start, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Myntra image URLs carry size placeholders: h_($height),q_($qualityPercentage),w_($width). */
export function fillImageTemplate(url: string): string {
  return url.replace(/\(\$height\)/g, "720").replace(/\(\$width\)/g, "540").replace(/\(\$qualityPercentage\)/g, "90").replace(/^http:\/\//, "https://");
}

function firstImageIn(media: J): string | null {
  if (!isObj(media)) return null;
  const albums = Array.isArray(media.albums) ? media.albums : [];
  for (const a of albums) {
    const imgs = isObj(a) && Array.isArray(a.images) ? a.images : [];
    for (const im of imgs) {
      const u = isObj(im) ? s(im.imageURL) ?? s(im.secureSrc) ?? s(im.src) : null;
      if (u) return fillImageTemplate(u);
    }
  }
  return null;
}

/** Myntra product data (`window.__myx.pdpData`). */
export function extractMyntra(html: string): PageProduct | null {
  const root = scriptJson(html, /window\.__myx\s*=\s*/);
  const pdp = isObj(root) ? root.pdpData : null;
  if (!isObj(pdp)) return null;
  const priceObj = isObj(pdp.price) ? pdp.price : {};
  const price = n(priceObj.discounted) ?? n(pdp.discountedPrice) ?? n(priceObj.mrp) ?? n(pdp.mrp);
  const mrpRaw = n(priceObj.mrp) ?? n(pdp.mrp);
  const sizes = Array.isArray(pdp.sizes) ? pdp.sizes.filter(isObj) : [];
  const flags = isObj(pdp.flags) ? pdp.flags : {};
  let inStock: boolean | null = null;
  if (flags.outOfStock === true) inStock = false;
  else if (sizes.length) inStock = sizes.some((z) => z.available === true || (typeof z.inventory === "number" && z.inventory > 0));
  else if (flags.outOfStock === false) inStock = true;
  const brand = isObj(pdp.brand) ? s(pdp.brand.name) : s(pdp.brand);
  return {
    name: s(pdp.name),
    brand,
    image: firstImageIn(pdp.media),
    price,
    mrp: mrpRaw != null && price != null && mrpRaw > price ? mrpRaw : null,
    currency: "INR",
    inStock,
    source: "myntra",
  };
}

/** Depth-limited search for an object that looks like a product with an MRP (common in Indian SSR state blobs). */
function findPriced(v: J, depth = 0): Record<string, J> | null {
  if (depth > 7 || v == null) return null;
  if (Array.isArray(v)) {
    for (const x of v.slice(0, 40)) {
      const r = findPriced(x, depth + 1);
      if (r) return r;
    }
    return null;
  }
  if (!isObj(v)) return null;
  const hasMrp = n(v.mrp) != null || n(v.MRP) != null || (isObj(v.price) && n(v.price.mrp) != null);
  const hasName = s(v.name) != null || s(v.productName) != null || s(v.title) != null;
  if (hasMrp && hasName) return v;
  for (const k of Object.keys(v).slice(0, 80)) {
    const r = findPriced(v[k], depth + 1);
    if (r) return r;
  }
  return null;
}

function extractEmbedded(html: string): PageProduct | null {
  const blob = scriptJson(html, /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>/i) ?? scriptJson(html, /window\.__(?:PRELOADED|INITIAL)_STATE__\s*=\s*/);
  const p = findPriced(blob);
  if (!p) return null;
  const priceObj = isObj(p.price) ? p.price : {};
  const mrp = n(p.mrp) ?? n(p.MRP) ?? n(priceObj.mrp);
  const price = n(p.sellingPrice) ?? n(p.offerPrice) ?? n(p.discountedPrice) ?? n(priceObj.discounted) ?? n(priceObj.value) ?? n(p.price) ?? mrp;
  return {
    name: s(p.name) ?? s(p.productName) ?? s(p.title),
    brand: isObj(p.brand) ? s(p.brand.name) : s(p.brand) ?? s(p.brandName),
    image: null,
    price,
    mrp: mrp != null && price != null && mrp > price ? mrp : null,
    currency: s(p.currency)?.toUpperCase() ?? null,
    inStock: typeof p.inStock === "boolean" ? p.inStock : p.outOfStock === true ? false : null,
    source: "embedded-json",
  };
}

const merge = (a: PageProduct, b: PageProduct | null): PageProduct =>
  !b
    ? a
    : {
        name: a.name ?? b.name,
        brand: a.brand ?? b.brand,
        image: a.image ?? b.image,
        price: a.price ?? b.price,
        mrp: a.mrp ?? b.mrp,
        currency: a.currency ?? b.currency,
        inStock: a.inStock ?? b.inStock,
        source: a.source,
      };

/** Best reading of a product page. Site-specific data wins; generic tags fill the gaps. */
export function extractStoreProduct(html: string, pageUrl: string): PageProduct {
  const g = extractProductMeta(html, pageUrl);
  const generic: PageProduct = {
    name: g.name,
    brand: g.brand,
    image: g.image,
    price: g.price != null && g.price > 0 ? g.price : null,
    mrp: g.listPrice ?? null,
    currency: g.currency,
    inStock: g.inStock ?? null,
    source: "generic",
  };
  let host = "";
  try {
    host = new URL(pageUrl).hostname;
  } catch {
    // keep generic
  }
  if (/(^|\.)myntra\.com$/.test(host)) {
    const m = extractMyntra(html);
    if (m && m.price != null) return merge(m, generic);
  }
  if (generic.price == null || generic.mrp == null) {
    const e = extractEmbedded(html);
    if (e && e.price != null) return generic.price == null ? merge(e, generic) : { ...generic, mrp: generic.mrp ?? (e.mrp != null && e.mrp > generic.price ? e.mrp : null) };
  }
  return generic;
}
