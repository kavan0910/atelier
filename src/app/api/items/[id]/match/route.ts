import { z } from "zod";
import { handler, HttpError, readJson } from "@/lib/wardrobe/http";
import { sameOrigin } from "@/lib/auth/request";
import { MatchError, applyMatch } from "@/lib/wardrobe/match-server";

type Ctx = { params: Promise<{ id: string }> };
const Body = z.object({ url: z.string().min(8).max(2000), image: z.string().max(2000).nullable().optional() });

/** POST { url, image? } — use a product from the last search: its photo becomes this piece's photo. */
export const POST = handler<Ctx>(async (req, user, ctx) => {
  if (!(await sameOrigin())) throw new HttpError(403, "Cross-origin request refused.");
  const { id } = await ctx.params;
  const { url, image } = await readJson(req, Body);
  try {
    return Response.json({ item: await applyMatch(user.id, id, url, image) });
  } catch (e) {
    if (e instanceof MatchError) throw new HttpError(e.status, e.message, { reason: e.reason });
    throw e;
  }
});
