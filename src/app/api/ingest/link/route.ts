import { z } from "zod";
import { handler, HttpError, readJson } from "@/lib/wardrobe/http";
import { ingestImage } from "@/lib/wardrobe/ingest";
import { extractProductMeta, safeFetch, type ProductMeta } from "@/lib/wardrobe/product";
import { validateProductUrl } from "@/lib/wardrobe/url-safety";

const Body = z.object({ url: z.string().min(4).max(2000) });

const PAGE_MAX = 3 * 1024 * 1024;
const IMAGE_MAX = 15 * 1024 * 1024;

/**
 * POST { url } → fetch product page (SSRF-guarded), extract JSON-LD/OpenGraph, download main image, tag it,
 * create a pending_review item. On failure returns { error, meta? } so the client can offer manual entry.
 */
export const POST = handler(async (req, user) => {
  const { url } = await readJson(req, Body);
  const parsed = validateProductUrl(url);
  const page = await safeFetch(parsed.toString(), { maxBytes: PAGE_MAX, timeoutMs: 12_000 });
  if (!/html|xml/i.test(page.contentType) && page.contentType) {
    throw new HttpError(422, "That link isn't a web page.", { meta: null });
  }
  const meta: ProductMeta = extractProductMeta(page.body.toString("utf8"), page.finalUrl);
  const sourceUrl = page.finalUrl;
  if (!meta.image) {
    throw new HttpError(422, "Couldn't find a product image on that page. Add the details by hand.", { meta: { ...meta, sourceUrl } });
  }
  let image: Buffer;
  try {
    const img = await safeFetch(meta.image, { maxBytes: IMAGE_MAX, timeoutMs: 12_000, accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8" });
    image = img.body;
  } catch {
    throw new HttpError(422, "Found the product but couldn't download its image. Add the details by hand.", { meta: { ...meta, sourceUrl } });
  }
  const hint = [meta.name, meta.brand && `brand: ${meta.brand}`, meta.description].filter(Boolean).join(" — ");
  const { item, ai } = await ingestImage(user.id, {
    original: image,
    hint,
    extra: { name: meta.name, brand: meta.brand, price: meta.price, currency: meta.currency, sourceUrl },
  });
  return Response.json({ item, ai, meta: { ...meta, sourceUrl } }, { status: 201 });
});
