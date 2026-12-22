import "server-only";
/**
 * "Your best shape": edit the person's own best-shape photo (a full-length front photo, plus optional left, right and
 * back photos for clarity) into the same photo at their best realistic shape. The photos are their own set, kept in
 * their folder (./best-shape-photos.ts), not the avatar's. Same guards as every other render: opt-in (`rendersOn`),
 * one render at a time per person, the shared daily cap (the row lives in `portraits`, so `usedToday` counts it),
 * identical requests share one call, a result is cached by its inputs and a failed call stores nothing. I/O is
 * injected (BestShapeDeps) so the flow is unit-testable.
 */
import { and, eq } from "drizzle-orm";
import { portraitAvailable, type AiPart } from "@/lib/ai/provider";
import { PORTRAIT_RENDERS_OFF, rendersOn } from "@/lib/ai/renders";
import { portraits, profiles } from "@/lib/db/schema";
import { inFlight, usedToday } from "@/lib/tryon/service";
import { usageFrom, type Usage } from "@/lib/tryon/core";
import { hashBytes, measurementHints } from "./core";
import { BEST_PHOTO_KINDS, BEST_SHAPE_NO_PHOTO, type BestPhotoKind } from "./best-shape-copy";
import { BEST_SHAPE_ITEM_KEY, BEST_SHAPE_PROMPT_VERSION, bestShapeKey, bestShapePrompt, ratioFor, type BestShapeRatio } from "./best-shape";
import { callImageModel } from "./ai-call";
import { PORTRAIT_NO_PROVIDER, PortraitError, planFor, type PortraitDeps } from "./service";

/** The person's best-shape photos: DATA_DIR-relative path and pixel size per kind (only the ones they added). */
export type BestPhotoPaths = Partial<Record<BestPhotoKind, { path: string; width: number; height: number }>>;

export type BestShapeDeps = PortraitDeps & { bestPhotos: (userId: string) => Promise<BestPhotoPaths> };

export type BestShapeStatus = {
  hasPhoto: boolean;
  provider: "gemini" | null;
  rendering: boolean;
  usage: Usage;
  /** DATA_DIR-relative path of each photo the person added ("Now" is the front one). */
  photos: Record<BestPhotoKind, string | null>;
  /** The result's shape (the front photo's own shape, snapped to one the model accepts). */
  ratio: BestShapeRatio;
  /** The best-shape render for exactly these photos, when one exists. */
  bestPath: string | null;
};

export type BestShapeResult = { frontPath: string; bestPath: string; ratio: BestShapeRatio; cached: boolean; usage: Usage };

const profileOf = (deps: Pick<PortraitDeps, "db">, userId: string) =>
  deps.db
    .select({ measurements: profiles.measurements, bodyFrame: profiles.bodyFrame, settings: profiles.settings })
    .from(profiles)
    .where(eq(profiles.userId, userId))
    .get();

type Profile = NonNullable<ReturnType<typeof profileOf>>;
type Inputs = {
  key: string;
  hints: string;
  ratio: BestShapeRatio;
  /** Photos in prompt order: the front first, then left, right, back (only those added). */
  images: { kind: BestPhotoKind; bytes: Buffer }[];
};

/** Read the person's photos and fingerprint them (plus everything else that shapes the prompt) into a cache key. */
async function inputsFor(deps: BestShapeDeps, userId: string, p: Profile, photos: BestPhotoPaths): Promise<Inputs> {
  const front = photos.front;
  if (!front) throw new PortraitError("no-photo", BEST_SHAPE_NO_PHOTO, 409);
  const images: Inputs["images"] = [];
  for (const kind of BEST_PHOTO_KINDS) {
    const entry = photos[kind];
    if (!entry) continue;
    try {
      images.push({ kind, bytes: await deps.loadImage(entry.path, userId) });
    } catch {
      // The front is the one that matters; a side or back photo missing on disk is skipped.
      if (kind === "front") throw new PortraitError("no-photo", "Your front photo is missing on disk. Add it again, then try again.", 409);
    }
  }
  const ratio = ratioFor(front.width, front.height);
  const hints = measurementHints(p.measurements);
  const plan = planFor(deps, p.settings);
  const key = bestShapeKey({
    photos: Object.fromEntries(images.map((i) => [i.kind, hashBytes(i.bytes)])),
    ratio,
    frame: p.bodyFrame,
    hints,
    model: plan.frontModel,
    size: plan.size,
  });
  return { key, hints, ratio, images };
}

async function cachedPath(deps: PortraitDeps, userId: string, key: string): Promise<string | null> {
  const row = deps.db.select().from(portraits).where(and(eq(portraits.key, key), eq(portraits.userId, userId))).get();
  return row && (await deps.exists(row.imagePath)) ? row.imagePath : null;
}

const usageNow = (deps: PortraitDeps, userId: string) => usageFrom(usedToday(deps.db, userId, deps.now()), deps.limit);

/** What exists for this person: their photos and the best-shape render made from exactly them. Never calls the model. */
export async function bestShapeStatus(deps: BestShapeDeps, userId: string): Promise<BestShapeStatus> {
  const p = profileOf(deps, userId);
  const photos = await deps.bestPhotos(userId);
  const status: BestShapeStatus = {
    hasPhoto: Boolean(photos.front),
    provider: portraitAvailable() ? "gemini" : null,
    rendering: rendersOn(p?.settings),
    usage: usageNow(deps, userId),
    photos: Object.fromEntries(BEST_PHOTO_KINDS.map((k) => [k, photos[k]?.path ?? null])) as BestShapeStatus["photos"],
    ratio: photos.front ? ratioFor(photos.front.width, photos.front.height) : "3:4",
    bestPath: null,
  };
  if (!p || !photos.front) return status;
  try {
    status.bestPath = await cachedPath(deps, userId, (await inputsFor(deps, userId, p, photos)).key);
  } catch {
    /* a photo missing on disk: report no render */
  }
  return status;
}

const g = globalThis as unknown as { __atelierBestShapeJobs?: Map<string, Promise<BestShapeResult>> };
const jobs = g.__atelierBestShapeJobs ?? (g.__atelierBestShapeJobs = new Map());

/** The best-shape render for this person's photos: cached, or one image call. */
export async function renderBestShape(deps: BestShapeDeps, userId: string, input: { regenerate?: boolean } = {}): Promise<BestShapeResult> {
  const profile = profileOf(deps, userId);
  const photos = await deps.bestPhotos(userId);
  if (!profile || !photos.front) throw new PortraitError("no-photo", BEST_SHAPE_NO_PHOTO, 409);

  // The same request already running (a double tap, a second tab): share it.
  const requestId = `${userId}|best|${input.regenerate ? "regen" : ""}`;
  const same = jobs.get(requestId);
  if (same) return { ...(await same), cached: true, usage: usageNow(deps, userId) };

  const work = (async (): Promise<BestShapeResult> => {
    const inputs = await inputsFor(deps, userId, profile, photos);
    const frontPath = photos.front!.path;
    if (!input.regenerate) {
      const hit = await cachedPath(deps, userId, inputs.key);
      if (hit) return { frontPath, bestPath: hit, ratio: inputs.ratio, cached: true, usage: usageNow(deps, userId) };
    }
    if (!portraitAvailable()) throw new PortraitError("no-provider", PORTRAIT_NO_PROVIDER, 503);
    if (!rendersOn(profile.settings)) throw new PortraitError("off", PORTRAIT_RENDERS_OFF, 409);
    if (!inFlight.tryAcquire(userId)) throw new PortraitError("busy", "Another render is still running. Wait for it to finish.", 429);
    try {
      if (usedToday(deps.db, userId, deps.now()) >= deps.limit) throw new PortraitError("cap", `That's today's ${deps.limit} renders. The counter resets at midnight.`, 429);

      const extras = inputs.images.filter((i) => i.kind !== "front").map((i) => i.kind as Exclude<BestPhotoKind, "front">);
      const parts: AiPart[] = [
        { type: "text", text: bestShapePrompt({ frame: profile.bodyFrame, hints: inputs.hints, extras }) },
        ...(await Promise.all(inputs.images.map(async (i) => ({ type: "image" as const, ...(await deps.prepare(i.bytes, "person")) })))),
      ];
      const plan = planFor(deps, profile.settings);
      const out = await callImageModel(
        { parts, model: plan.frontModel, size: plan.size, aspectRatio: inputs.ratio, label: "best-shape" },
        {
          declined: "Gemini declined to edit this photo. A photo in shorts or a fitted tank top, or a different pose, usually works.",
          failed: "Gemini couldn't make this one. Try again, or try a clearer, full-length front photo.",
        },
      );

      const imagePath = await deps.saveRender(userId, inputs.key, out.data, out.mediaType);
      const old = deps.db.select().from(portraits).where(eq(portraits.key, inputs.key)).get();
      // A previous take is kept as history (it still counts towards today's cap).
      if (old) deps.db.update(portraits).set({ key: `${inputs.key}:r${old.createdAt}` }).where(eq(portraits.key, inputs.key)).run();
      deps.db
        .insert(portraits)
        .values({ key: inputs.key, userId, itemKey: BEST_SHAPE_ITEM_KEY, angle: "front", imagePath, promptVersion: BEST_SHAPE_PROMPT_VERSION, createdAt: deps.now() })
        .run();
      return { frontPath, bestPath: imagePath, ratio: inputs.ratio, cached: false, usage: usageNow(deps, userId) };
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
 * Delete the files of every best-shape render this person has (the rows stay: they are what today's render count is
 * made of, and a row whose file is gone is just a cache miss). Called when a photo they made them from is removed or
 * replaced, so "delete your photos" also deletes the pictures made from them. Returns how many files were removed.
 */
export async function forgetBestShapeRenders(db: PortraitDeps["db"], userId: string, removeFile: (rel: string) => Promise<boolean>): Promise<number> {
  const rows = db.select({ imagePath: portraits.imagePath }).from(portraits).where(and(eq(portraits.userId, userId), eq(portraits.itemKey, BEST_SHAPE_ITEM_KEY))).all();
  let n = 0;
  for (const r of rows) if (await removeFile(r.imagePath)) n++;
  return n;
}
