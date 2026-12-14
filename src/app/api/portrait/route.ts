import { connection } from "next/server";
import { z } from "zod";
import { sameOrigin } from "@/lib/auth/request";
import { ApiError, body, json, route } from "@/lib/stylist/http";
import { imageUrl } from "@/lib/wardrobe/constants";
import { ANGLES } from "@/lib/portrait/core";
import { appPortraitDeps } from "@/lib/portrait/server";
import { PortraitError, portraitStatus, renderPortrait } from "@/lib/portrait/service";

const Ids = z.array(z.string().min(1).max(80)).max(20);

/**
 * GET /api/portrait?items=a,b (omit, or items=base, for the base portrait)
 *   → { angles: { front: url | null, … }, sharp: { … }, hasPhoto, provider, rendering, photoUrl, usage, quality, plan }
 */
export const GET = route(async (req, user) => {
  await connection();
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

/** POST /api/portrait { itemIds | null, angle, regenerate?, size? } → { imagePath, imageUrl, angle, cached, sharp, extra, usage } */
export const POST = route(async (req, user) => {
  await connection();
  if (!(await sameOrigin())) throw new ApiError(403, "Cross-origin request refused");
  const input = await body(req, Body);
  try {
    const r = await renderPortrait(appPortraitDeps(), user.id, input);
    const extra = Object.fromEntries(Object.entries(r.extra ?? {}).map(([a, p]) => [a, imageUrl(p)]));
    return json({ imagePath: r.imagePath, imageUrl: imageUrl(r.imagePath), angle: r.angle, cached: r.cached, sharp: Boolean(r.sharp), extra, usage: r.usage });
  } catch (e) {
    if (e instanceof PortraitError) return json({ error: e.message, code: e.code }, e.status);
    throw e;
  }
});
