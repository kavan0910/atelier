import "server-only";
/**
 * Product matching, bound to the app: live search/fetch/vision deps, the owner's countries, a per-item result
 * cache, a daily cap, and applying the chosen product (its photo becomes the piece's photo).
 *
 *   searchMatches(userId, itemId)            // cached for an hour per item; counts against the daily cap
 *   applyMatch(userId, itemId, url, image?)  // a URL from the last search (one of its photos), or a pasted product link
 */
import { and, eq, like, ne } from "drizzle-orm";
import sharp from "sharp";
import { db, schema } from "@/lib/db/client";
import { aiStatus, generateObject, searchWeb } from "@/lib/ai/provider";
import { aiPrefs } from "@/lib/ai/preferences";
import { getProfile } from "@/lib/auth/profile";
import { getMoneySettings } from "@/lib/money/budget";
import { robotsFor } from "@/lib/stores/robots-cache";
import { readPage } from "@/lib/stores/browser-fetch";
import { extractStoreProduct } from "@/lib/stores/extract";
import { dayKey } from "@/lib/stores/caps";
import { getItem, updateItem, type Item } from "./queries";
import { deleteStored, isUserPath, readStored, saveImage, toAiImage } from "./storage";
import { extractProductImages, safeFetch } from "./product";
import { checkUrl, validateProductUrl } from "./url-safety";
import { resolveGroundingRedirect } from "@/lib/ai/gemini";
import {
  RANK_SYSTEM,
  RankAnswerSchema,
  STORES_SYSTEM,
  StoresAnswerSchema,
  cleanDomain,
  countriesFor,
  findMatches,
  rankParts,
  storesPrompt,
  type MatchCandidate,
  type MatchDeps,
  type MatchResult,
} from "./match";

const PAGE_MAX = 4 * 1024 * 1024;
const IMAGE_MAX = 15 * 1024 * 1024;
const CACHE_MS = 60 * 60 * 1000;
const USAGE_PREFIX = "match-ai:";
export const MATCH_DAILY_DEFAULT = 25;

export class MatchError extends Error {
  constructor(public status: number, message: string, public reason?: string) {
    super(message);
  }
}

export function matchDailyLimit(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.ATELIER_MATCH_DAILY_LIMIT?.trim());
  return Number.isFinite(n) && n >= 0 && env.ATELIER_MATCH_DAILY_LIMIT?.trim() ? Math.floor(n) : MATCH_DAILY_DEFAULT;
}

// ───────────── daily counter (job_runs rows "match-ai:<userId>:<day>", lastStatus "n:<count>") ─────────────

const usageName = (userId: string, now: number) => `${USAGE_PREFIX}${userId}:${dayKey(now)}`;
export function matchesUsedToday(userId: string, now = Date.now()): number {
  const row = db.select().from(schema.jobRuns).where(eq(schema.jobRuns.name, usageName(userId, now))).get();
  return Number(/^n:(\d+)$/.exec(row?.lastStatus ?? "")?.[1] ?? 0);
}
function bumpUsage(userId: string, now: number) {
  const name = usageName(userId, now);
  const set = { lastRunAt: now, lastStatus: `n:${matchesUsedToday(userId, now) + 1}`, lastError: null };
  db.insert(schema.jobRuns).values({ name, ...set }).onConflictDoUpdate({ target: schema.jobRuns.name, set }).run();
  db.delete(schema.jobRuns).where(and(like(schema.jobRuns.name, `${USAGE_PREFIX}${userId}:%`), ne(schema.jobRuns.name, name))).run();
}

// ───────────── per-item cache + in-flight dedupe ─────────────

type Cached = { at: number; result: MatchResult };
const g = globalThis as unknown as { __atelierMatchCache?: Map<string, Cached>; __atelierMatchInFlight?: Map<string, Promise<MatchResult>> };
const cache = (): Map<string, Cached> => (g.__atelierMatchCache ??= new Map());
const inFlight = (): Map<string, Promise<MatchResult>> => (g.__atelierMatchInFlight ??= new Map());
const key = (userId: string, itemId: string) => `${userId}:${itemId}`;

// ───────────── the owner's context ─────────────

function ownerContext(userId: string) {
  const settings = getMoneySettings(userId);
  const currencies = [...Object.keys(settings.budgets ?? {}), settings.homeCurrency ?? ""].filter(Boolean);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  const dep = settings.shopDepartment;
  const frame = getProfile(userId).bodyFrame;
  const department = dep === "men" || (!dep && frame === "masculine") ? "men's" : dep === "women" || (!dep && frame === "feminine") ? "women's" : null;
  return { countries: countriesFor(currencies, tz), department };
}

// ───────────── live deps ─────────────

function liveDeps(userId: string): MatchDeps {
  const prefer = aiPrefs(userId).text;
  return {
    resolveStores: async (brand, countries) => {
      const ans = await generateObject({ task: "match", system: STORES_SYSTEM, parts: [{ type: "text", text: storesPrompt(brand, countries) }], schema: StoresAnswerSchema, schemaName: "stores", maxTokens: 600, prefer });
      const domains = [...new Set(ans.stores.map((s) => cleanDomain(s.domain)).filter((d): d is string => !!d))].slice(0, 3);
      // Each must exist and resolve to a public address (the same check every page fetch does again).
      const ok = await Promise.all(domains.map((d) => checkUrl(`https://${d}/`).then(() => true, () => false)));
      return domains.filter((_, i) => ok[i]);
    },
    search: (o) => searchWeb({ ...o, prefer }),
    fetchPage: async (url) => {
      const r = await readPage(url, { maxBytes: PAGE_MAX, timeoutMs: 8_000 });
      return { html: r.html, finalUrl: r.finalUrl };
    },
    robots: robotsFor,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    resolveUrl: (url) => resolveGroundingRedirect(url),
    loadImage: async (url) => {
      const r = await safeFetch(url, { maxBytes: 8 * 1024 * 1024, timeoutMs: 8_000, accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8" });
      const jpeg = await sharp(r.body, { failOn: "error", limitInputPixels: 60_000_000 }).rotate().resize(448, 448, { fit: "inside" }).flatten({ background: "#ffffff" }).jpeg({ quality: 80 }).toBuffer();
      return { type: "image", mediaType: "image/jpeg", data: jpeg.toString("base64") };
    },
    rank: async (photo, candidates) => {
      const ans = await generateObject({ task: "match", system: RANK_SYSTEM, parts: rankParts(photo, candidates), schema: RankAnswerSchema, schemaName: "ranking", maxTokens: 1200, prefer });
      return ans.matches;
    },
  };
}

async function ownerPhoto(userId: string, item: Item) {
  const rel = item.cutoutImage ?? item.originalImage;
  if (!rel || !isUserPath(userId, rel)) return null;
  try {
    const { base64, mediaType } = await toAiImage(await readStored(rel), 768);
    return { type: "image" as const, mediaType, data: base64 };
  } catch {
    return null;
  }
}

// ───────────── search ─────────────

export async function searchMatches(userId: string, itemId: string, opts: { fresh?: boolean; now?: number } = {}): Promise<MatchResult & { cached: boolean }> {
  const now = opts.now ?? Date.now();
  const item = getItem(userId, itemId);
  if (!item) throw new MatchError(404, "Item not found.");
  if (!item.brand?.trim()) return { status: "no_brand", stores: [], candidates: [], searches: 0, cached: false };
  const k = key(userId, itemId);
  const hit = cache().get(k);
  if (hit && !opts.fresh && now - hit.at < CACHE_MS) return { ...hit.result, cached: true };
  const running = inFlight().get(k);
  if (running) return { ...(await running), cached: false };

  if (!aiStatus({ text: aiPrefs(userId).text }).text) throw new MatchError(503, "Finding the product needs a Gemini or Anthropic key.", "no_ai");
  const limit = matchDailyLimit();
  if (matchesUsedToday(userId, now) >= limit) throw new MatchError(429, `That's today's ${limit} product searches. The counter resets at midnight.`, "cap");
  bumpUsage(userId, now);

  const run = (async () => {
    const ctx = ownerContext(userId);
    const result = await findMatches(
      { item, photo: await ownerPhoto(userId, item), countries: ctx.countries, department: ctx.department },
      liveDeps(userId),
    );
    cache().set(k, { at: Date.now(), result });
    return result;
  })();
  inFlight().set(k, run);
  try {
    return { ...(await run), cached: false };
  } finally {
    inFlight().delete(k);
  }
}

// ───────────── apply ─────────────

/** A product link the owner pasted (search didn't find it): read the page like any found candidate. */
async function readPastedProduct(raw: string): Promise<MatchCandidate> {
  let page: Awaited<ReturnType<typeof safeFetch>>;
  try {
    page = await safeFetch(validateProductUrl(raw).toString(), { maxBytes: PAGE_MAX, timeoutMs: 12_000 });
  } catch {
    throw new MatchError(422, "Couldn't open that link. Check it's a product page.", "link");
  }
  const html = page.body.toString("utf8");
  const p = extractStoreProduct(html, page.finalUrl);
  const images = extractProductImages(html, page.finalUrl);
  if (p.image && !images.includes(p.image)) images.unshift(p.image);
  if (!images.length) throw new MatchError(422, "Couldn't find a product photo on that page.", "link");
  return { url: page.finalUrl, name: p.name?.replace(/\s*[|–-]\s*[^|–-]*$/, "").trim() ?? "", brand: p.brand, images, price: p.price, currency: p.currency, inStock: p.inStock, score: null, reason: null };
}

/**
 * Use a found product for this piece: its photo becomes the piece's photo (the old photo and cutout are removed),
 * and the product name and page are saved. The browser then cuts the new photo out, as for a product link.
 */
export async function applyMatch(userId: string, itemId: string, url: string, imageUrl?: string | null): Promise<Item> {
  const item = getItem(userId, itemId);
  if (!item) throw new MatchError(404, "Item not found.");
  const found = cache().get(key(userId, itemId))?.result.candidates.find((c) => c.url === url) ?? (await readPastedProduct(url));
  const image = imageUrl && found.images.includes(imageUrl) ? imageUrl : found.images[0];
  let bytes: Buffer;
  try {
    bytes = (await safeFetch(image, { maxBytes: IMAGE_MAX, timeoutMs: 12_000, accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8" })).body;
  } catch {
    throw new MatchError(502, "Couldn't download that product photo. Try another photo or product.", "image");
  }
  const rel = await saveImage(userId, bytes, "original", itemId);
  const old = [item.originalImage, item.cutoutImage];
  const updated = updateItem(userId, itemId, {
    originalImage: rel,
    cutoutImage: null,
    sourceUrl: found.url,
    name: found.name || item.name,
    brand: item.brand ?? found.brand,
  });
  if (!updated) throw new MatchError(404, "Item not found.");
  for (const o of old) if (o && o !== rel) await deleteStored(userId, o);
  cache().delete(key(userId, itemId));
  return updated;
}
