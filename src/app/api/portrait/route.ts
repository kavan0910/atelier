import { connection } from "next/server";
import { z } from "zod";
import { sameOrigin } from "@/lib/auth/request";
import { ApiError, body, json, route } from "@/lib/stylist/http";
import { imageUrl } from "@/lib/wardrobe/constants";
import { ANGLES } from "@/lib/portrait/core";
import { appBestShapeDeps, appHairDeps, appPortraitDeps, hairCandidates } from "@/lib/portrait/server";
import { getProfile } from "@/lib/auth/profile";
import { hairStatus, renderHair } from "@/lib/portrait/hair-service";
import { HAIRSTYLE_IDS } from "@/lib/portrait/hairstyles";
import { PortraitError, portraitStatus, renderPortrait } from "@/lib/portrait/service";
import { bestShapeStatus, renderBestShape } from "@/lib/portrait/best-shape-service";

const Ids = z.array(z.string().min(1).max(80)).max(20);

/**
 * GET /api/portrait?items=a,b (omit, or items=base, for the base portrait)
 *   → { angles: { front: url | null, … }, sharp: { … }, hasPhoto, provider, rendering, photoUrl, usage, quality, plan }
 */
export const GET = route(async (req, user) => {
  await connection();
  // ?mode=hair → { hasSource, provider, rendering, usage, sourceUrl, results: { styleId: url }, candidate: { from, url } | null, frame, hairStyle }
  if (new URL(req.url).searchParams.get("mode") === "hair") {
    const h = await hairStatus(appHairDeps(), user.id);
    const profile = getProfile(user.id);
    const candidate = (await hairCandidates(user.id))[0] ?? null;
    return json({
      hasSource: h.hasSource,
      provider: h.provider,
      rendering: h.rendering,
      usage: h.usage,
      sourceUrl: imageUrl(h.sourcePath),
      results: Object.fromEntries(Object.entries(h.results).map(([id, p]) => [id, imageUrl(p)])),
      candidate: candidate ? { from: candidate.from, url: imageUrl(candidate.path) } : null,
      frame: profile.bodyFrame,
      hairStyle: profile.hairStyle,
    });
  }
  // ?mode=best-shape → { hasPhoto, provider, rendering, usage, photos, ratio, bestUrl } ("Your best shape": your own photos and the edit).
  if (new URL(req.url).searchParams.get("mode") === "best-shape") {
    const b = await bestShapeStatus(appBestShapeDeps(), user.id);
    return json({
      hasPhoto: b.hasPhoto,
      provider: b.provider,
      rendering: b.rendering,
      usage: b.usage,
      photos: Object.fromEntries(Object.entries(b.photos).map(([k, p]) => [k, imageUrl(p)])),
      ratio: b.ratio,
      bestUrl: imageUrl(b.bestPath),
    });
  }
  const raw = new URL(req.url).searchParams.get("items")?.trim() ?? "";
  const parsed = Ids.safeParse(raw && raw !== "base" ? raw.split(",").filter(Boolean) : []);
  if (!parsed.success) throw new ApiError(400, "items: expected up to 20 comma-separated ids.");
  const s = await portraitStatus(appPortraitDeps(), user.id, parsed.data.length ? parsed.data : null);
  const angles = Object.fromEntries(ANGLES.map((a) => [a, imageUrl(s.angles[a])]));
  const sharp = Object.fromEntries(ANGLES.map((a) => [a, imageUrl(s.sharp[a])]));
  return json({ angles, sharp, hasPhoto: s.hasPhoto, provider: s.provider, rendering: s.rendering, photoUrl: imageUrl(s.photoPath), usage: s.usage, quality: s.quality, plan: s.plan });
});

const Body = z.object({
  itemIds: Ids.nullable(),
  angle: z.enum(ANGLES),
  regenerate: z.boolean().optional(),
  /** "2K": the sharper re-make of a 1K frame (asked for when you zoom in). */
  size: z.literal("2K").optional(),
});

const BestBody = z.object({ mode: z.literal("best-shape"), regenerate: z.boolean().optional() });
const HairBody = z.object({ mode: z.literal("hair"), styleId: z.enum(HAIRSTYLE_IDS as [string, ...string[]]), regenerate: z.boolean().optional() });

/**
 * POST /api/portrait { mode: "hair", styleId, regenerate? } → { sourceUrl, imageUrl, styleId, cached, usage }
 * POST /api/portrait { mode: "best-shape", regenerate? } → { frontUrl, bestUrl, ratio, cached, usage }
 * POST /api/portrait { itemIds | null, angle, regenerate?, size? } → { imagePath, imageUrl, angle, cached, sharp, extra, usage } */
export const POST = route(async (req, user) => {
  await connection();
  if (!(await sameOrigin())) throw new ApiError(403, "Cross-origin request refused");
  const input = await body(req, z.union([BestBody, HairBody, Body]));
  if ("mode" in input && input.mode === "hair") {
    try {
      const r = await renderHair(appHairDeps(), user.id, { styleId: input.styleId, regenerate: input.regenerate });
      return json({ sourceUrl: imageUrl(r.sourcePath), imageUrl: imageUrl(r.imagePath), styleId: r.styleId, cached: r.cached, usage: r.usage });
    } catch (e) {
      if (e instanceof PortraitError) return json({ error: e.message, code: e.code }, e.status);
      throw e;
    }
  }
  if ("mode" in input) {
    try {
      const r = await renderBestShape(appBestShapeDeps(), user.id, { regenerate: input.regenerate });
      return json({ frontUrl: imageUrl(r.frontPath), bestUrl: imageUrl(r.bestPath), ratio: r.ratio, cached: r.cached, usage: r.usage });
    } catch (e) {
      if (e instanceof PortraitError) return json({ error: e.message, code: e.code }, e.status);
      throw e;
    }
  }
  try {
    const r = await renderPortrait(appPortraitDeps(), user.id, input);
    const extra = Object.fromEntries(Object.entries(r.extra ?? {}).map(([a, p]) => [a, imageUrl(p)]));
    return json({ imagePath: r.imagePath, imageUrl: imageUrl(r.imagePath), angle: r.angle, cached: r.cached, sharp: Boolean(r.sharp), extra, usage: r.usage });
  } catch (e) {
    if (e instanceof PortraitError) return json({ error: e.message, code: e.code }, e.status);
    throw e;
  }
});
