import "server-only";
/**
 * "Try a hairstyle": edit the person's own head-and-hair crop (./hair-source.ts) to show one hairstyle from the
 * catalog. Same guards as every other render: opt-in (`rendersOn`), one render at a time per person, the shared daily
 * cap (the row lives in `portraits`, so `usedToday` counts it), identical requests share one call, a result is cached
 * by its inputs and a failed call stores nothing. Renders only the style asked for, never the whole catalog. I/O is
 * injected (HairDeps) so the flow is unit-testable.
 */
import { and, eq, like } from "drizzle-orm";
import { portraitAvailable, type AiPart } from "@/lib/ai/provider";
import { PORTRAIT_RENDERS_OFF, rendersOn } from "@/lib/ai/renders";
import { portraits, profiles } from "@/lib/db/schema";
import { inFlight, usedToday } from "@/lib/tryon/service";
import { usageFrom, type Usage } from "@/lib/tryon/core";
import { hashBytes } from "./core";
import { HAIRSTYLES, hairStyleById } from "./hairstyles";
import { HAIR_ITEM_PREFIX, HAIR_PROMPT_VERSION, HAIR_RATIO, hairItemKey, hairKey, hairPrompt } from "./hair";
import { callImageModel } from "./ai-call";
import { PORTRAIT_NO_PROVIDER, PortraitError, planFor, type PortraitDeps } from "./service";

/** The person's head crop: DATA_DIR-relative path. */
export type HairSourcePath = { path: string; width: number; height: number } | null;
export type HairDeps = PortraitDeps & { hairSource: (userId: string) => Promise<HairSourcePath> };

export const HAIR_NO_SOURCE = "Choose a photo of your face first. Hairstyles are tried on a close crop of your head.";

export type HairStatus = {
  hasSource: boolean;
  provider: "gemini" | null;
  rendering: boolean;
  usage: Usage;
  sourcePath: string | null;
  /** The render for each style already made from this exact crop. */
  results: Record<string, string>;
};
export type HairResult = { sourcePath: string; imagePath: string; styleId: string; cached: boolean; usage: Usage };

const profileOf = (deps: Pick<PortraitDeps, "db">, userId: string) =>
  deps.db.select({ settings: profiles.settings }).from(profiles).where(eq(profiles.userId, userId)).get();

const usageNow = (deps: PortraitDeps, userId: string) => usageFrom(usedToday(deps.db, userId, deps.now()), deps.limit);

async function cachedPath(deps: PortraitDeps, userId: string, key: string): Promise<string | null> {
  const row = deps.db.select().from(portraits).where(and(eq(portraits.key, key), eq(portraits.userId, userId))).get();
  return row && (await deps.exists(row.imagePath)) ? row.imagePath : null;
}

/** The crop's bytes and the key prefix inputs; throws no-photo when the crop is missing on disk. */
async function loadSource(deps: HairDeps, userId: string, src: NonNullable<HairSourcePath>) {
  try {
    const bytes = await deps.loadImage(src.path, userId);
    return { bytes, hash: hashBytes(bytes) };
  } catch {
    throw new PortraitError("no-photo", "Your hair photo is missing on disk. Choose your photo again.", 409);
  }
}

/** What exists for this person: the crop and every style already made from it. Never calls the model. */
export async function hairStatus(deps: HairDeps, userId: string): Promise<HairStatus> {
  const p = profileOf(deps, userId);
  const src = await deps.hairSource(userId);
  const status: HairStatus = {
    hasSource: Boolean(src),
    provider: portraitAvailable() ? "gemini" : null,
    rendering: rendersOn(p?.settings),
    usage: usageNow(deps, userId),
    sourcePath: src?.path ?? null,
    results: {},
  };
  if (!src) return status;
  try {
    const { hash } = await loadSource(deps, userId, src);
    const plan = planFor(deps, p?.settings);
    for (const s of HAIRSTYLES) {
      const hit = await cachedPath(deps, userId, hairKey({ sourceHash: hash, styleId: s.id, model: plan.frontModel, size: plan.size }));
      if (hit) status.results[s.id] = hit;
    }
  } catch {
    /* crop missing on disk: report none */
  }
  return status;
}

const g = globalThis as unknown as { __atelierHairJobs?: Map<string, Promise<HairResult>> };
const jobs = g.__atelierHairJobs ?? (g.__atelierHairJobs = new Map());

/** The render of one hairstyle on this person's crop: cached, or one image call. */
export async function renderHair(deps: HairDeps, userId: string, input: { styleId: string; regenerate?: boolean }): Promise<HairResult> {
  const style = hairStyleById(input.styleId);
  if (!style) throw new PortraitError("failed", "That hairstyle isn't in the list.", 400);
  const profile = profileOf(deps, userId);
  const src = await deps.hairSource(userId);
  if (!profile || !src) throw new PortraitError("no-photo", HAIR_NO_SOURCE, 409);

  // The same request already running (a double tap, a second tab): share it.
  const requestId = `${userId}|hair|${style.id}|${input.regenerate ? "regen" : ""}`;
  const same = jobs.get(requestId);
  if (same) return { ...(await same), cached: true, usage: usageNow(deps, userId) };

  const work = (async (): Promise<HairResult> => {
    const { bytes, hash } = await loadSource(deps, userId, src);
    const plan = planFor(deps, profile.settings);
    const key = hairKey({ sourceHash: hash, styleId: style.id, model: plan.frontModel, size: plan.size });
    if (!input.regenerate) {
      const hit = await cachedPath(deps, userId, key);
      if (hit) return { sourcePath: src.path, imagePath: hit, styleId: style.id, cached: true, usage: usageNow(deps, userId) };
    }
    if (!portraitAvailable()) throw new PortraitError("no-provider", PORTRAIT_NO_PROVIDER, 503);
    if (!rendersOn(profile.settings)) throw new PortraitError("off", PORTRAIT_RENDERS_OFF, 409);
    if (!inFlight.tryAcquire(userId)) throw new PortraitError("busy", "Another render is still running. Wait for it to finish.", 429);
    try {
      if (usedToday(deps.db, userId, deps.now()) >= deps.limit) throw new PortraitError("cap", `That's today's ${deps.limit} renders. The counter resets at midnight.`, 429);
      const parts: AiPart[] = [{ type: "text", text: hairPrompt(style) }, { type: "image", ...(await deps.prepare(bytes, "person")) }];
      const out = await callImageModel(
        { parts, model: plan.frontModel, size: plan.size, aspectRatio: HAIR_RATIO, label: "hair" },
        {
          declined: "Gemini declined to edit this photo. Try a different photo of your face, with your hair fully in view.",
          failed: "Gemini couldn't make this one. Try again, or choose a clearer, closer photo of your face.",
        },
      );
      const imagePath = await deps.saveRender(userId, key, out.data, out.mediaType);
      const old = deps.db.select().from(portraits).where(eq(portraits.key, key)).get();
      // A previous take is kept as history (it still counts towards today's cap).
      if (old) deps.db.update(portraits).set({ key: `${key}:r${old.createdAt}` }).where(eq(portraits.key, key)).run();
      deps.db
        .insert(portraits)
        .values({ key, userId, itemKey: hairItemKey(style.id), angle: "front", imagePath, promptVersion: HAIR_PROMPT_VERSION, createdAt: deps.now() })
        .run();
      return { sourcePath: src.path, imagePath, styleId: style.id, cached: false, usage: usageNow(deps, userId) };
    } finally {
      inFlight.release(userId);
    }
  })();
  jobs.set(requestId, work);
  try {
    return await work;
  } finally {
    jobs.delete(requestId);
  }
}

/**
 * Delete the files of every hairstyle render this person has (the rows stay: they make up today's render count, and a
 * row whose file is gone is just a cache miss). Called when the crop they were made from is replaced or removed.
 */
export async function forgetHairRenders(db: PortraitDeps["db"], userId: string, removeFile: (rel: string) => Promise<boolean>): Promise<number> {
  const rows = db.select({ imagePath: portraits.imagePath }).from(portraits).where(and(eq(portraits.userId, userId), like(portraits.itemKey, `${HAIR_ITEM_PREFIX}%`))).all();
  let n = 0;
  for (const r of rows) if (await removeFile(r.imagePath)) n++;
  return n;
}
