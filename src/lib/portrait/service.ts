import "server-only";
/**
 * The photo-real portrait avatar: Gemini renders the real person, from their own photos, wearing a look (or plain
 * neutral clothes for the base portrait), one camera angle at a time. The front angle is always rendered first; the
 * other angles use it as the canonical reference. Shares the daily render cap and the per-user in-flight guard
 * with try-on. I/O is injected (./server.ts wires the app) so the flow is unit-testable.
 *
 * Cost (./plan.ts): Economy renders 1K, other angles on the cheaper model with lean references, mirrors the right
 * side from the left (free, cached like a render) and re-makes one frame at 2K only when asked (zoom). Every
 * result is cached by its inputs; identical concurrent requests share one call; failed calls store nothing.
 */
import { and, eq } from "drizzle-orm";
import { AiRequestError, AiResponseError, AiUnavailableError, generatePortrait, portraitAvailable, type AiPart } from "@/lib/ai/provider";
import { portraits, profiles, type Settings } from "@/lib/db/schema";
import { getItems } from "@/lib/wardrobe/core";
import { garmentDescription, orderLayers, usageFrom, type Usage } from "@/lib/tryon/core";
import { inFlight, usedToday, type TryOnDeps } from "@/lib/tryon/service";
import { PORTRAIT_RENDERS_OFF, rendersOn } from "@/lib/ai/renders";
import {
  ANGLES,
  PORTRAIT_PROMPT_VERSION,
  SHARPEN_PROMPT,
  expectedFacing,
  identityHash,
  itemKeyOf,
  leanGarments,
  measurementHints,
  mirrorKey,
  portraitKey,
  portraitPrompt,
  referenceRoles,
  renderVariant,
  sharpKey,
  type Angle,
  type PortraitRef,
} from "./core";
import { captureRefsFor, capturesFingerprint, type CaptureFrame } from "./captures";
import { MIRROR_OF, portraitPlan, portraitQuality, sourceAngle, type PortraitPlan, type PortraitQuality } from "./plan";

export type PortraitDeps = Omit<TryOnDeps, "saveRender"> & {
  saveRender: (userId: string, key: string, data: Buffer, mediaType: string) => Promise<string>;
  /** Front (canon) model: GEMINI_PORTRAIT_MODEL or the image model. Part of every cache key. */
  model: string;
  /** Economy model for the other angles (GEMINI_PORTRAIT_ANGLE_MODEL). Default: `model`. */
  angleModel?: string;
  /** Env for the plan overrides (ATELIER_PORTRAIT_*). Default: none. */
  env?: Record<string, string | undefined>;
  /**
   * Optional: make a side or three-quarter render face the edge its angle names (image models sometimes mirror
   * left and right). Returns the image to save. Never throws: on any failure it returns the input unchanged.
   * Runs only on rendered frames, never on mirrored ones.
   */
  orient?: (data: Buffer, mediaType: string, angle: Angle) => Promise<Buffer>;
  /** Flip an image horizontally (sharp). Without it the right side is always rendered. */
  mirror?: (data: Buffer, mediaType: string) => Promise<{ data: Buffer; mediaType: string }>;
  /** Optional: the person's guided capture frames (real photos per angle). None = render as before. */
  loadCaptures?: (userId: string) => Promise<CaptureFrame[]>;
};

export type PortraitErrorCode = "no-photo" | "no-provider" | "no-items" | "cap" | "busy" | "failed" | "off";

export class PortraitError extends Error {
  constructor(
    readonly code: PortraitErrorCode,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "PortraitError";
  }
}

export const PORTRAIT_NO_PROVIDER = "The turning portrait needs a Gemini key. Add one in Me → AI.";
export const PORTRAIT_NO_PHOTO = "Add a full-length front photo on the Me screen, under Photos of you. The portrait is made from it.";

export type PortraitResult = {
  imagePath: string;
  angle: Angle;
  cached: boolean;
  usage: Usage;
  /** The frame is the 2K re-make (size "2K" requests). */
  sharp?: boolean;
  /** Frames made for free alongside this one (the mirrored twin of a left render). */
  extra?: Partial<Record<Angle, string>>;
};

export type PortraitStatus = {
  hasPhoto: boolean;
  provider: "gemini" | null;
  /** New renders allowed (settings.portraitRenders, off by default). Existing renders are listed either way. */
  rendering: boolean;
  photoPath: string | null;
  usage: Usage;
  /** DATA_DIR-relative render per angle for this look, or null when it hasn't been rendered (for these photos). */
  angles: Record<Angle, string | null>;
  /** The 2K re-make per angle, when one was made (Economy zoom). */
  sharp: Record<Angle, string | null>;
  quality: PortraitQuality;
  plan: Pick<PortraitPlan, "prefetch" | "sharpenOnZoom" | "mirrorRight" | "size">;
};

const emptyAngles = () => Object.fromEntries(ANGLES.map((a) => [a, null])) as Record<Angle, string | null>;

function profileOf(deps: Pick<PortraitDeps, "db">, userId: string) {
  return deps.db
    .select({ bodyPhotos: profiles.bodyPhotos, facePhotos: profiles.facePhotos, measurements: profiles.measurements, settings: profiles.settings })
    .from(profiles)
    .where(eq(profiles.userId, userId))
    .get();
}

/** The cost plan for this person (their quality setting, the env overrides, the configured models). */
export function planFor(deps: Pick<PortraitDeps, "model" | "angleModel" | "env" | "mirror">, settings: Settings | null | undefined): PortraitPlan {
  const env = deps.env ?? {};
  const plan = portraitPlan(portraitQuality(settings?.portraitQuality, env), { portrait: deps.model, angle: deps.angleModel ?? deps.model }, env);
  return deps.mirror ? plan : { ...plan, mirrorRight: false };
}

type Identity = {
  hash: string;
  hints: string;
  images: { front: Buffer; side: Buffer | null; back: Buffer | null; faces: Buffer[] };
  captures: CaptureFrame[];
};

/** Read the person's photos and fingerprint them. Missing optional photos are skipped, not fatal. */
async function loadIdentity(deps: PortraitDeps, userId: string, p: NonNullable<ReturnType<typeof profileOf>>): Promise<Identity> {
  const optional = async (rel?: string | null) => {
    if (!rel) return null;
    try {
      return await deps.loadImage(rel, userId);
    } catch {
      return null;
    }
  };
  let front: Buffer;
  try {
    front = await deps.loadImage(p.bodyPhotos.front!, userId);
  } catch {
    throw new PortraitError("no-photo", "Your front photo is missing on disk. Upload it again on the Me screen, under Photos of you.", 409);
  }
  const [side, back, ...faces] = await Promise.all([optional(p.bodyPhotos.side), optional(p.bodyPhotos.back), ...(p.facePhotos ?? []).slice(0, 3).map(optional)]);
  const hints = measurementHints(p.measurements);
  const faceList = faces.filter((f): f is Buffer => Boolean(f));
  let captures: CaptureFrame[] = [];
  try {
    captures = (await deps.loadCaptures?.(userId)) ?? [];
  } catch {
    captures = [];
  }
  return {
    hash: identityHash({ front, side, back, faces: faceList, hints, model: deps.model, captures: capturesFingerprint(captures) }),
    hints,
    images: { front, side, back, faces: faceList },
    captures,
  };
}

function findRow(deps: Pick<PortraitDeps, "db">, userId: string, key: string) {
  return deps.db.select().from(portraits).where(and(eq(portraits.key, key), eq(portraits.userId, userId))).get();
}

/** A cached file for this key, or null (a row whose file is gone counts as missing). */
async function cachedPath(deps: PortraitDeps, userId: string, key: string): Promise<string | null> {
  const row = findRow(deps, userId, key);
  return row && (await deps.exists(row.imagePath)) ? row.imagePath : null;
}

// ---------- keys ----------

/** Every cache key for one look under one plan. Non-front keys need the front render's path. */
function keysOf(deps: PortraitDeps, plan: PortraitPlan, identity: string, itemKey: string) {
  const frontVariant = renderVariant(plan.frontModel, plan.size, deps.model);
  const angleVariant = renderVariant(plan.angleModel, plan.size, deps.model);
  const front = portraitKey(identity, itemKey, "front", null, frontVariant);
  const modelOf = (a: Angle) => (a === "front" ? plan.frontModel : plan.angleModel);
  /** The render (or mirror) that stands for `a`. */
  const base = (a: Angle, frontPath: string | null): string => {
    if (a === "front") return front;
    const src = sourceAngle(plan, a);
    const key = portraitKey(identity, itemKey, src, frontPath, angleVariant);
    return src === a ? key : mirrorKey(key);
  };
  /** The 2K re-make of `a` (a mirrored angle is the flipped re-make of its left twin). */
  const sharp = (a: Angle, frontPath: string | null): string => {
    const src = sourceAngle(plan, a);
    const k = sharpKey(base(src, frontPath), modelOf(src));
    return src === a ? k : mirrorKey(k);
  };
  return { front, base, sharp, modelOf };
}

/** The current render for each angle of this look (only renders made from these exact photos and this front). */
async function anglesFor(deps: PortraitDeps, userId: string, plan: PortraitPlan, identity: string, itemKey: string) {
  const angles = emptyAngles();
  const sharp = emptyAngles();
  const k = keysOf(deps, plan, identity, itemKey);
  const front = await cachedPath(deps, userId, k.front);
  if (!front) return { angles, sharp };
  for (const a of ANGLES) {
    angles[a] = a === "front" ? front : await cachedPath(deps, userId, k.base(a, front));
    if (plan.sharpenOnZoom && angles[a]) sharp[a] = await cachedPath(deps, userId, k.sharp(a, front));
  }
  return { angles, sharp };
}

export async function portraitStatus(deps: PortraitDeps, userId: string, itemIds: string[] | null): Promise<PortraitStatus> {
  const p = profileOf(deps, userId);
  const plan = planFor(deps, p?.settings);
  const photoPath = p?.bodyPhotos?.front ?? null;
  const usage = usageFrom(usedToday(deps.db, userId, deps.now()), deps.limit);
  const provider = portraitAvailable() ? "gemini" : null;
  const rendering = rendersOn(p?.settings);
  const shared = { rendering, quality: plan.quality, plan: { prefetch: plan.prefetch, sharpenOnZoom: plan.sharpenOnZoom, mirrorRight: plan.mirrorRight, size: plan.size } };
  if (!p || !photoPath) return { hasPhoto: false, provider, photoPath: null, usage, angles: emptyAngles(), sharp: emptyAngles(), ...shared };
  let found = { angles: emptyAngles(), sharp: emptyAngles() };
  try {
    const id = await loadIdentity(deps, userId, p);
    found = await anglesFor(deps, userId, plan, id.hash, itemKeyOf(validIds(deps, userId, itemIds)));
  } catch {
    /* photo missing on disk: report no renders; POST explains */
  }
  return { hasPhoto: true, provider, photoPath, usage, ...found, ...shared };
}

/** Only this user's pieces count towards the look's key. */
function validIds(deps: Pick<PortraitDeps, "db">, userId: string, itemIds: string[] | null): string[] | null {
  if (!itemIds?.length) return null;
  return getItems(deps.db, userId, [...new Set(itemIds)]).map((i) => i.id);
}

// New renders are opt-in (they cost money); shared with try-on.
export { rendersOn, PORTRAIT_RENDERS_OFF } from "@/lib/ai/renders";

type RenderInput = { itemIds: string[] | null; angle: Angle; regenerate?: boolean; /** "2K": the zoom re-make of a 1K frame. */ size?: "2K" };

// ---------- coalescing ----------

/**
 * Work in progress per (user, cache key), so a second request for the same frame waits for the first one's call
 * instead of failing as busy or paying twice. Kept on globalThis so dev reloads share it.
 */
const g = globalThis as unknown as { __atelierPortraitJobs?: Map<string, Promise<unknown>> };
const jobs = g.__atelierPortraitJobs ?? (g.__atelierPortraitJobs = new Map());

/** The portrait request holding each user's render guard (others needing its front wait for it to finish). */
const holders = new Map<string, { itemKey: string; done: Promise<void> }>();

function once<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const running = jobs.get(id);
  if (running) return running as Promise<T>;
  const p = fn().finally(() => jobs.delete(id));
  jobs.set(id, p);
  return p;
}

/**
 * Render (or return the cached) portrait for one angle. A non-front angle whose front doesn't exist yet renders the
 * front first, in the same call, so a non-front angle is never generated without it. A mirrored angle renders its
 * left twin first if needed. `size: "2K"` returns the 2K re-make of the frame (rendering the frame first if needed).
 */
export async function renderPortrait(deps: PortraitDeps, userId: string, input: RenderInput): Promise<PortraitResult> {
  const profile = profileOf(deps, userId);
  if (!profile?.bodyPhotos?.front) throw new PortraitError("no-photo", PORTRAIT_NO_PHOTO, 409);
  if (!portraitAvailable()) throw new PortraitError("no-provider", PORTRAIT_NO_PROVIDER, 503);
  const plan = planFor(deps, profile.settings);
  const wantSharp = input.size === "2K" && plan.sharpenOnZoom;

  const base = !input.itemIds?.length;
  const found = base ? [] : getItems(deps.db, userId, [...new Set(input.itemIds!)]);
  const items = orderLayers(found.filter((i) => i.cutoutImage || i.originalImage));
  if (!base && !items.length) throw new PortraitError("no-items", "None of these pieces has a photo yet, so the portrait can't show them.", 422);
  const itemKey = itemKeyOf(base ? null : found.map((i) => i.id));

  const usage = () => usageFrom(usedToday(deps.db, userId, deps.now()), deps.limit);

  // The same request already running (a double tap, a retry, a second tab): wait for it and share its result.
  const requestId = `${userId}|req|${itemKey}|${input.angle}|${wantSharp ? "2K" : plan.size}|${plan.quality}|${input.regenerate ? "regen" : ""}`;
  const same = jobs.get(requestId) as Promise<PortraitResult> | undefined;
  if (same) return { ...(await same), cached: true, usage: usage() };

  const work = (async (): Promise<PortraitResult> => {
    const identity = await loadIdentity(deps, userId, profile);
    const keys = keysOf(deps, plan, identity.hash, itemKey);
    for (;;) {
      // Already made (a client retry, a revisit): no lock, no call.
      if (!input.regenerate) {
        const front = await cachedPath(deps, userId, keys.front);
        if (front) {
          const hit = input.angle === "front" && !wantSharp ? front : await cachedPath(deps, userId, wantSharp ? keys.sharp(input.angle, front) : keys.base(input.angle, front));
          if (hit) return { imagePath: hit, angle: input.angle, cached: true, usage: usage(), ...(wantSharp ? { sharp: true } : {}) };
        }
        // Another request is rendering the front this one needs: wait for it, then look again.
        const frontJob = jobs.get(`${userId}|${keys.front}`);
        if (frontJob) {
          await frontJob.catch(() => undefined);
          continue;
        }
      }
      // Nothing cached for this frame: a render would call the paid image model. Refuse unless renders are turned on.
      if (!rendersOn(profile.settings)) throw new PortraitError("off", PORTRAIT_RENDERS_OFF, 409);
      if (inFlight.tryAcquire(userId)) break;
      // The guard is held by a render of this same look (it may be making the front this one needs): wait for it,
      // then look again. A different look, or a try-on, is a plain "busy".
      const holder = holders.get(userId);
      if (holder && holder.itemKey === itemKey && !input.regenerate) {
        await holder.done;
        continue;
      }
      throw new PortraitError("busy", "Another render is still running. Wait for it to finish.", 429);
    }
    let freed!: () => void;
    holders.set(userId, { itemKey, done: new Promise<void>((r) => (freed = r)) });
    try {
      const garments = await Promise.all(
        items.map(async (item) => {
          const bytes = await deps.loadImage((item.cutoutImage ?? item.originalImage)!, userId);
          return { image: await deps.prepare(bytes, "garment"), description: garmentDescription(item), categoryGroup: item.categoryGroup };
        }),
      );
      const ctx: Ctx = { deps, userId, identity, itemKey, base, garments, plan, keys, made: 0 };
      return await produce(ctx, input.angle, Boolean(input.regenerate), wantSharp);
    } finally {
      holders.delete(userId);
      inFlight.release(userId);
      freed();
    }
  })();
  jobs.set(requestId, work);
  try {
    return await work;
  } finally {
    jobs.delete(requestId);
  }
}

type Ctx = {
  deps: PortraitDeps;
  userId: string;
  identity: Identity;
  itemKey: string;
  base: boolean;
  garments: { image: { data: string; mediaType: "image/jpeg" | "image/png" | "image/webp" }; description: string; categoryGroup: string }[];
  plan: PortraitPlan;
  keys: ReturnType<typeof keysOf>;
  /** Image calls made by this request (for `cached`). */
  made: number;
};

type Made = { path: string; key: string };

async function produce(ctx: Ctx, angle: Angle, regenerate: boolean, wantSharp: boolean): Promise<PortraitResult> {
  const { deps, userId, plan, keys } = ctx;
  const regenFront = regenerate && angle === "front";
  const front = await ensureRender(ctx, "front", null, regenFront);
  let out: Made;
  const extra: Partial<Record<Angle, string>> = {};
  if (angle === "front") out = front;
  else {
    const src = sourceAngle(plan, angle);
    const left = await ensureRender(ctx, src, front.path, regenerate && src === angle);
    if (src === angle) {
      out = left;
      // A left render brings its mirrored right twin for free (Economy).
      const twin = (Object.keys(MIRROR_OF) as Angle[]).find((a) => MIRROR_OF[a] === angle);
      if (plan.mirrorRight && twin) {
        const m = await ensureMirror(ctx, keys.base(twin, front.path), left, twin, regenerate);
        extra[twin] = m.path;
      }
    } else out = await ensureMirror(ctx, keys.base(angle, front.path), left, angle, regenerate);
  }
  if (wantSharp) {
    const src = sourceAngle(plan, angle);
    const srcMade = src === angle ? out : await ensureRender(ctx, src, front.path, false);
    const sharpSrc = await ensureSharp(ctx, src, keys.sharp(src, front.path), srcMade);
    out = src === angle ? sharpSrc : await ensureMirror(ctx, keys.sharp(angle, front.path), sharpSrc, angle, false);
  }
  return {
    imagePath: out.path,
    angle,
    cached: ctx.made === 0,
    usage: usageFrom(usedToday(deps.db, userId, deps.now()), deps.limit),
    ...(wantSharp ? { sharp: true } : {}),
    ...(Object.keys(extra).length ? { extra } : {}),
  };
}

/** Throw the cap error before spending, when today's renders are used up. */
function checkCap(ctx: Ctx) {
  const used = usedToday(ctx.deps.db, ctx.userId, ctx.deps.now());
  if (used >= ctx.deps.limit) throw new PortraitError("cap", `That's today's ${ctx.deps.limit} renders. The counter resets at midnight.`, 429);
}

/** Store a new file under `key`; a previous take is kept as history (it still counts towards today's cap). */
async function store(ctx: Ctx, key: string, angle: Angle, data: Buffer, mediaType: string): Promise<string> {
  const { deps, userId } = ctx;
  const imagePath = await deps.saveRender(userId, key, data, mediaType);
  const old = findRow(deps, userId, key);
  if (old) deps.db.update(portraits).set({ key: `${key}:r${old.createdAt}` }).where(eq(portraits.key, key)).run();
  deps.db.insert(portraits).values({ key, userId, itemKey: ctx.itemKey, angle, imagePath, promptVersion: PORTRAIT_PROMPT_VERSION, createdAt: deps.now() }).run();
  return imagePath;
}

/** A rendered (not mirrored) angle: cached, or one image call. */
function ensureRender(ctx: Ctx, angle: Angle, frontPath: string | null, regenerate: boolean): Promise<Made> {
  const key = ctx.keys.base(angle, frontPath);
  return once(`${ctx.userId}|${key}`, async () => {
    const hit = regenerate ? null : await cachedPath(ctx.deps, ctx.userId, key);
    if (hit) return { path: hit, key };
    checkCap(ctx);
    const out = await callModel(ctx, {
      parts: await renderParts(ctx, angle, frontPath),
      model: ctx.keys.modelOf(angle),
      size: ctx.plan.size,
      task: "portrait",
    });
    // Facing check (one cheap vision call) only where left and right can be mixed up.
    const data = ctx.deps.orient && expectedFacing(angle) ? await ctx.deps.orient(out.data, out.mediaType, angle) : out.data;
    return { path: await store(ctx, key, angle, data, out.mediaType), key };
  });
}

/** A flipped copy of `source` (no call, never counted as a render). */
function ensureMirror(ctx: Ctx, key: string, source: Made, angle: Angle, regenerate: boolean): Promise<Made> {
  return once(`${ctx.userId}|${key}`, async () => {
    const hit = regenerate ? null : await cachedPath(ctx.deps, ctx.userId, key);
    if (hit) return { path: hit, key };
    const bytes = await ctx.deps.loadImage(source.path, ctx.userId);
    const type = source.path.endsWith(".png") ? "image/png" : source.path.endsWith(".webp") ? "image/webp" : "image/jpeg";
    const flipped = await ctx.deps.mirror!(bytes, type);
    return { path: await store(ctx, key, angle, flipped.data, flipped.mediaType), key };
  });
}

/** The 2K re-make of a finished frame: one image call with only that frame as the reference. */
function ensureSharp(ctx: Ctx, angle: Angle, key: string, source: Made): Promise<Made> {
  return once(`${ctx.userId}|${key}`, async () => {
    const hit = await cachedPath(ctx.deps, ctx.userId, key);
    if (hit) return { path: hit, key };
    checkCap(ctx);
    const bytes = await ctx.deps.loadImage(source.path, ctx.userId);
    const out = await callModel(ctx, {
      parts: [{ type: "text", text: SHARPEN_PROMPT }, { type: "image", ...(await ctx.deps.prepare(bytes, "person")) }],
      model: ctx.keys.modelOf(angle),
      size: "2K",
      task: "portrait-sharpen",
    });
    return { path: await store(ctx, key, angle, out.data, out.mediaType), key };
  });
}

async function callModel(ctx: Ctx, o: { parts: AiPart[]; model: string; size: PortraitPlan["size"]; task: "portrait" | "portrait-sharpen" }) {
  let out: Awaited<ReturnType<typeof generatePortrait>>;
  try {
    out = await generatePortrait({ parts: o.parts, aspectRatio: "3:4", imageSize: o.size, model: o.model, task: o.task });
  } catch (e) {
    if (e instanceof AiUnavailableError) throw new PortraitError("no-provider", PORTRAIT_NO_PROVIDER, 503);
    if (e instanceof AiRequestError) {
      if (e.kind === "rate_limit") throw new PortraitError("failed", "Gemini is busy. Try again in a minute.", 503);
      if (e.kind === "auth") throw new PortraitError("no-provider", "The Gemini key was rejected. Check your Gemini key in Me → AI.", 503);
      if (e.kind === "billing") throw new PortraitError("failed", "Your Gemini account has no credit left. Add credit or turn on billing in Google AI Studio, then try again.", 402);
      if (e.kind === "timeout") throw new PortraitError("failed", "The portrait took too long. Try again.", 504);
    }
    if (e instanceof AiResponseError) throw new PortraitError("failed", "Gemini couldn't render this portrait. Try again, or try a clearer front photo.", 502);
    console.error("[portrait]", e);
    throw new PortraitError("failed", "Gemini didn't respond. Try again in a minute.", 502);
  }
  if (!out?.data?.byteLength) throw new PortraitError("failed", "Gemini returned an empty image.", 502);
  ctx.made++;
  return out;
}

/** The prompt and reference images for one rendered angle, in the order the prompt numbers them. */
async function renderParts(ctx: Ctx, angle: Angle, frontImagePath: string | null): Promise<AiPart[]> {
  const { deps, userId, identity } = ctx;
  // Real frames from this angle (guided capture), when the person has them. A frame missing on disk is skipped.
  const picked = captureRefsFor(angle, identity.captures);
  const realBytes = async (f: CaptureFrame | null) => {
    if (!f) return null;
    try {
      return { frame: f, bytes: await deps.loadImage(f.path, userId) };
    } catch {
      return null;
    }
  };
  const [realBody, realFace] = await Promise.all([realBytes(picked.body), realBytes(picked.face)]);
  const lean = ctx.plan.leanRefs && angle !== "front";

  const roles = referenceRoles(
    angle,
    {
      side: Boolean(identity.images.side),
      back: Boolean(identity.images.back),
      faces: identity.images.faces.length,
      captureBody: Boolean(realBody),
      captureFace: Boolean(realFace),
    },
    { lean },
  );
  const refs: PortraitRef[] = [];
  const images: AiPart[] = [];
  let face = 0;
  for (const role of roles) {
    if (role === "capture-body" || role === "capture-face") {
      const real = role === "capture-body" ? realBody! : realFace!;
      images.push({ type: "image", ...(await deps.prepare(real.bytes, "person")) });
      refs.push({ role, yaw: real.frame.yaw, angle });
      continue;
    }
    const bytes =
      role === "front-render"
        ? await deps.loadImage(frontImagePath!, userId)
        : role === "front-photo"
          ? identity.images.front
          : role === "side-photo"
            ? identity.images.side!
            : role === "back-photo"
              ? identity.images.back!
              : identity.images.faces[face++];
    images.push({ type: "image", ...(await deps.prepare(bytes, "person")) });
    refs.push({ role });
  }
  const sendGarments = !lean || leanGarments(angle);
  if (sendGarments) {
    for (const g of ctx.garments) {
      images.push({ type: "image", ...g.image });
      refs.push({ role: "garment", description: g.description, categoryGroup: g.categoryGroup });
    }
  }
  const text = portraitPrompt({ angle, refs, hints: identity.hints, base: ctx.base, outfit: sendGarments ? undefined : ctx.garments.map((g) => g.description) });
  return [{ type: "text", text }, ...images];
}
