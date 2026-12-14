import "server-only";
/**
 * AI department check for store picks whose listing doesn't say who they're for. With Shop set to Men (or Women),
 * each such product is shown to the model once (name, store, URL and a small photo) and sorted into men / women /
 * unisex / kids; women's (or men's) and children's pieces are then dropped. Verdicts are kept per product URL for 90
 * days in ai_cache, so saved picks can be filtered without another call. Any failure keeps the pick.
 */
import sharp from "sharp";
import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { generateObject, resolveProvider, type AiPart } from "@/lib/ai/provider";
import { safeFetch } from "@/lib/wardrobe/product";
import type { Frame } from "@/lib/money/gaps-core";
import { AUDIENCE_SYSTEM, audienceFits, needsAudienceCheck, type Audience } from "./audience-core";
import { pickText } from "./shopify";

const TASK = "audience";
const TTL_MS = 90 * 24 * 60 * 60 * 1000;
const BATCH = 10;
const key = (url: string) => `audience:v1:${url}`;

const Answer = z.object({ items: z.array(z.object({ index: z.number().int(), audience: z.enum(["men", "women", "unisex", "kids"]) })) });

/** Cached verdicts for these product URLs. */
export function cachedAudiences(urls: readonly string[], now = Date.now()): Map<string, Audience> {
  const out = new Map<string, Audience>();
  if (!urls.length) return out;
  try {
    const rows = db.select().from(schema.aiCache).where(and(eq(schema.aiCache.task, TASK), inArray(schema.aiCache.key, urls.map(key)))).all();
    for (const r of rows) if (r.expiresAt > now) out.set(r.key.slice("audience:v1:".length), (typeof r.value === "string" ? r.value : String(r.value)).replace(/"/g, "") as Audience);
  } catch {
    /* table missing in a fresh test DB */
  }
  return out;
}

function remember(url: string, a: Audience, now: number) {
  db.insert(schema.aiCache)
    .values({ key: key(url), task: TASK, value: a as never, expiresAt: now + TTL_MS })
    .onConflictDoUpdate({ target: schema.aiCache.key, set: { value: a as never, expiresAt: now + TTL_MS } })
    .run();
}

async function smallPhoto(url: string | null): Promise<AiPart | null> {
  if (!url || !/^https?:\/\//.test(url)) return null;
  try {
    const r = await safeFetch(url, { maxBytes: 8 * 1024 * 1024, timeoutMs: 8_000, accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8" });
    const jpeg = await sharp(r.body, { failOn: "error", limitInputPixels: 60_000_000 }).rotate().resize(320, 320, { fit: "inside" }).flatten({ background: "#ffffff" }).jpeg({ quality: 75 }).toBuffer();
    return { type: "image", mediaType: "image/jpeg", data: jpeg.toString("base64") };
  } catch {
    return null;
  }
}

type Cand = { url: string; name: string; image: string | null; brand?: string | null };

/**
 * Keep only candidates that fit the department. Products whose text already says who they're for were handled by
 * fitsDepartment; the rest are checked (cache first, then the model in small batches).
 */
export async function screenAudience<T extends Cand>(cands: readonly T[], frame: Frame, now = Date.now()): Promise<T[]> {
  const unsure = cands.filter((c) => needsAudienceCheck(pickText(c), frame));
  if (!unsure.length) return [...cands];
  const known = cachedAudiences(unsure.map((c) => c.url), now);
  const todo = unsure.filter((c) => !known.has(c.url));
  if (todo.length && resolveProvider("auto")) {
    for (let i = 0; i < todo.length; i += BATCH) {
      const batch = todo.slice(i, i + BATCH);
      const photos = await Promise.all(batch.map((c) => smallPhoto(c.image)));
      const parts: AiPart[] = [];
      batch.forEach((c, j) => {
        parts.push({ type: "text", text: `Product ${j}: ${c.name}${c.brand ? ` by ${c.brand}` : ""} — ${c.url}` });
        if (photos[j]) parts.push(photos[j]!);
      });
      parts.push({ type: "text", text: `Return {"items":[{"index":0,"audience":"men"}]} with one entry per product (indexes 0 to ${batch.length - 1}).` });
      try {
        const ans = await generateObject({ task: "tagger", system: AUDIENCE_SYSTEM, parts, schema: Answer, schemaName: "audience", maxTokens: 600, retries: 1, cache: false });
        for (const it of ans.items) {
          const c = batch[it.index];
          if (!c) continue;
          known.set(c.url, it.audience);
          remember(c.url, it.audience, now);
        }
      } catch (e) {
        console.warn("[shop] audience check failed:", e instanceof Error ? e.message : e);
      }
    }
  }
  return cands.filter((c) => !needsAudienceCheck(pickText(c), frame) || audienceFits(known.get(c.url), frame));
}
