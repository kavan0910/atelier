import "server-only";
/**
 * "See it on me": render a look on the user's own front body photo via the provider-neutral `generateTryOn`.
 * I/O is injected (see ./server.ts for the app wiring) so the flow is unit-testable against an in-memory DB.
 */
import { and, count, eq, gte, notLike } from "drizzle-orm";
import { AiRequestError, AiResponseError, AiUnavailableError, generateTryOn, resolveImageProvider } from "@/lib/ai/provider";
import type { Db } from "@/lib/wardrobe/core";
import { getItems } from "@/lib/wardrobe/core";
import { aiUsage, portraits, profiles, tryOnCache } from "@/lib/db/schema";
import { TRYON_RENDERS_OFF, rendersOn } from "@/lib/ai/renders";
import { InFlight, garmentDescription, orderLayers, startOfDay, tryOnCacheKey, usageFrom, type Usage } from "./core";

export type PreparedImage = { data: string; mediaType: "image/jpeg" | "image/png" | "image/webp" };

export type TryOnDeps = {
  db: Db;
  /** Raw bytes of a stored image path (user upload or /demo/… asset). */
  loadImage: (rel: string, userId: string) => Promise<Buffer>;
  /** Downscale + strip metadata + encode for the AI provider. */
  prepare: (bytes: Buffer, kind: "person" | "garment") => Promise<PreparedImage>;
  /** Persist a render under the user's tryon folder; returns the DATA_DIR-relative path. */
  saveRender: (userId: string, key: string, data: Buffer, mediaType: string) => Promise<string>;
  exists: (rel: string) => Promise<boolean>;
  now: () => number;
  limit: number;
};

export type TryOnErrorCode = "no-items" | "no-photo" | "no-provider" | "cap" | "busy" | "failed" | "off";

export class TryOnError extends Error {
  constructor(
    readonly code: TryOnErrorCode,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "TryOnError";
  }
}

export const NO_PROVIDER_MESSAGE = "Try-on needs a Gemini or FASHN key. Add one in Me → AI.";
export const NO_PHOTO_MESSAGE = "Add a full-length front photo on the Me screen, under Photos of you. Try-ons use it to dress you.";

export type TryOnResult = {
  imagePath: string; // DATA_DIR-relative; serve via /api/files/<path>
  personPath: string;
  provider: string;
  cached: boolean;
  itemIds: string[];
  usage: Usage;
};

export type TryOnStatus = {
  usage: Usage;
  provider: "gemini" | "fashn" | null;
  /** New try-ons allowed (settings.portraitRenders, off by default). A try-on already made is still served. */
  rendering: boolean;
  hasPhoto: boolean;
  personPath: string | null;
};

/** One AI render at a time per user, shared by try-on and the portrait avatar. */
const g = globalThis as unknown as { __atelierTryOnInFlight?: InFlight };
export const inFlight = g.__atelierTryOnInFlight ?? (g.__atelierTryOnInFlight = new InFlight());

function profileOf(db: Db, userId: string) {
  return db.select({ bodyPhotos: profiles.bodyPhotos, settings: profiles.settings }).from(profiles).where(eq(profiles.userId, userId)).get();
}

/**
 * Renders made today: try-ons, portrait angles and wardrobe photo clean-ups (one shared daily cap). Mirrored frames
 * cost nothing and don't count.
 */
export function usedToday(db: Db, userId: string, now: number): number {
  const since = startOfDay(now);
  const tryons = db
    .select({ n: count() })
    .from(tryOnCache)
    .where(and(eq(tryOnCache.userId, userId), gte(tryOnCache.createdAt, since)))
    .get();
  const portraitRows = db
    .select({ n: count() })
    .from(portraits)
    .where(and(eq(portraits.userId, userId), gte(portraits.createdAt, since), notLike(portraits.key, "mirror:%")))
    .get();
  const cleanups = db
    .select({ n: count() })
    .from(aiUsage)
    .where(and(eq(aiUsage.userId, userId), eq(aiUsage.task, "cleanup"), eq(aiUsage.ok, true), gte(aiUsage.createdAt, since)))
    .get();
  return (tryons?.n ?? 0) + (portraitRows?.n ?? 0) + (cleanups?.n ?? 0);
}

export function tryOnStatus(deps: Pick<TryOnDeps, "db" | "now" | "limit">, userId: string): TryOnStatus {
  const p = profileOf(deps.db, userId);
  const personPath = p?.bodyPhotos?.front ?? null;
  return {
    usage: usageFrom(usedToday(deps.db, userId, deps.now()), deps.limit),
    provider: resolveImageProvider(p?.settings?.tryOnProvider ?? "auto"),
    rendering: rendersOn(p?.settings),
    hasPhoto: Boolean(personPath),
    personPath,
  };
}

/** Try-ons in progress per request, so a repeated request waits for the first instead of failing as busy. */
const tryOnJobs = ((globalThis as unknown as { __atelierTryOnJobs?: Map<string, Promise<TryOnResult>> }).__atelierTryOnJobs ??= new Map());

export async function runTryOn(deps: TryOnDeps, userId: string, input: { itemIds: string[]; regenerate?: boolean }): Promise<TryOnResult> {
  const id = `${userId}|${[...new Set(input.itemIds)].sort().join(",")}|${input.regenerate ? "regen" : ""}`;
  const same = tryOnJobs.get(id);
  if (same) {
    const r = await same;
    return { ...r, cached: true, usage: usageFrom(usedToday(deps.db, userId, deps.now()), deps.limit) };
  }
  const work = runTryOnOnce(deps, userId, input);
  tryOnJobs.set(id, work);
  try {
    return await work;
  } finally {
    tryOnJobs.delete(id);
  }
}

async function runTryOnOnce(deps: TryOnDeps, userId: string, input: { itemIds: string[]; regenerate?: boolean }): Promise<TryOnResult> {
  const ids = [...new Set(input.itemIds)];
  if (!ids.length) throw new TryOnError("no-items", "Pick a look first.", 400);

  const profile = profileOf(deps.db, userId);
  const personPath = profile?.bodyPhotos?.front;
  if (!personPath) throw new TryOnError("no-photo", NO_PHOTO_MESSAGE, 409);

  const provider = resolveImageProvider(profile?.settings?.tryOnProvider ?? "auto");
  if (!provider) throw new TryOnError("no-provider", NO_PROVIDER_MESSAGE, 503);

  const found = getItems(deps.db, userId, ids);
  const items = orderLayers(found.filter((i) => i.cutoutImage || i.originalImage));
  if (!items.length) throw new TryOnError("no-items", "None of these pieces has a photo to try on yet.", 422);

  if (!inFlight.tryAcquire(userId)) throw new TryOnError("busy", "Another render is still running. Wait for it to finish.", 429);
  try {
    let personBytes: Buffer;
    try {
      personBytes = await deps.loadImage(personPath, userId);
    } catch {
      throw new TryOnError("no-photo", "Your front photo is missing on disk. Upload it again on the Me screen, under Photos of you.", 409);
    }
    const key = tryOnCacheKey(personBytes, ids, provider);
    const now = deps.now();

    const hit = deps.db.select().from(tryOnCache).where(and(eq(tryOnCache.key, key), eq(tryOnCache.userId, userId))).get();
    if (hit && !input.regenerate && (await deps.exists(hit.imagePath))) {
      return { imagePath: hit.imagePath, personPath, provider: hit.provider ?? provider, cached: true, itemIds: ids, usage: usageFrom(usedToday(deps.db, userId, now), deps.limit) };
    }

    // Nothing cached for this look: a try-on would call the paid image model. Refuse unless renders are turned on.
    if (!rendersOn(profile?.settings)) throw new TryOnError("off", TRYON_RENDERS_OFF, 409);

    const used = usedToday(deps.db, userId, now);
    if (used >= deps.limit) {
      throw new TryOnError("cap", `That's today's ${deps.limit} renders. The counter resets at midnight.`, 429);
    }

    const person = await deps.prepare(personBytes, "person");
    const garments = await Promise.all(
      items.map(async (item) => {
        const bytes = await deps.loadImage((item.cutoutImage ?? item.originalImage)!, userId);
        const img = await deps.prepare(bytes, "garment");
        return { image: { type: "image" as const, ...img }, description: garmentDescription(item), categoryGroup: item.categoryGroup };
      }),
    );

    let out: Awaited<ReturnType<typeof generateTryOn>>;
    try {
      out = await generateTryOn({ person: { type: "image", ...person }, garments, prefer: provider });
    } catch (e) {
      if (e instanceof AiUnavailableError) throw new TryOnError("no-provider", NO_PROVIDER_MESSAGE, 503);
      if (e instanceof AiRequestError) {
        if (e.kind === "rate_limit") throw new TryOnError("failed", "The try-on engine is busy. Try again in a minute.", 503);
        if (e.kind === "auth") throw new TryOnError("no-provider", "The try-on key was rejected. Check your Gemini or FASHN key in Me → AI.", 503);
        if (e.kind === "billing") throw new TryOnError("failed", "Your Gemini account has no credit left. Add credit or turn on billing in Google AI Studio, then try again.", 402);
        if (e.kind === "timeout") throw new TryOnError("failed", "The render took too long. Try again.", 504);
      }
      if (e instanceof AiResponseError) throw new TryOnError("failed", "The try-on engine couldn't render this look. Try again, or try a clearer front photo.", 502);
      console.error("[tryon]", e);
      throw new TryOnError("failed", "The try-on engine didn't respond. Try again in a minute.", 502);
    }
    if (!out?.data?.byteLength) throw new TryOnError("failed", "The try-on engine returned an empty image.", 502);

    const imagePath = await deps.saveRender(userId, key, out.data, out.mediaType);
    if (hit) {
      // Keep the previous render as history (and so it still counts towards today's cap): re-key it, then
      // the fresh render takes the canonical key.
      deps.db.update(tryOnCache).set({ key: `${key}:r${hit.createdAt}` }).where(eq(tryOnCache.key, key)).run();
    }
    deps.db.insert(tryOnCache).values({ key, userId, imagePath, provider: out.provider || provider, itemIds: ids, createdAt: now }).run();
    return { imagePath, personPath, provider: out.provider || provider, cached: false, itemIds: ids, usage: usageFrom(used + 1, deps.limit) };
  } finally {
    inFlight.release(userId);
  }
}
