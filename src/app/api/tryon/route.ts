import { connection } from "next/server";
import { z } from "zod";
import { sameOrigin } from "@/lib/auth/request";
import { ApiError, body, json, route } from "@/lib/stylist/http";
import { imageUrl } from "@/lib/wardrobe/constants";
import { appTryOnDeps } from "@/lib/tryon/server";
import { TryOnError, runTryOn, tryOnStatus } from "@/lib/tryon/service";

/** GET /api/tryon → { usage: {used, limit, remaining}, provider, rendering, hasPhoto, personUrl } for the button/viewer. */
export const GET = route(async (_req, user) => {
  await connection();
  const s = tryOnStatus(appTryOnDeps(), user.id);
  return json({ usage: s.usage, provider: s.provider, rendering: s.rendering, hasPhoto: s.hasPhoto, personUrl: imageUrl(s.personPath) });
});

const Body = z.object({
  itemIds: z.array(z.string().min(1).max(80)).min(1).max(20),
  regenerate: z.boolean().optional(),
});

/** POST /api/tryon { itemIds, regenerate? } → { imageUrl, personUrl, provider, cached, usage } */
export const POST = route(async (req, user) => {
  await connection();
  if (!(await sameOrigin())) throw new ApiError(403, "Cross-origin request refused");
  const input = await body(req, Body);
  try {
    const r = await runTryOn(appTryOnDeps(), user.id, input);
    return json({ imageUrl: imageUrl(r.imagePath), personUrl: imageUrl(r.personPath), provider: r.provider, cached: r.cached, itemIds: r.itemIds, usage: r.usage });
  } catch (e) {
    if (e instanceof TryOnError) return json({ error: e.message, code: e.code }, e.status);
    throw e;
  }
});
