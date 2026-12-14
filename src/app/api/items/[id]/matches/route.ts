import { handler, HttpError } from "@/lib/wardrobe/http";
import { sameOrigin } from "@/lib/auth/request";
import { MatchError, searchMatches } from "@/lib/wardrobe/match-server";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST { fresh?: boolean } — find this piece on its brand's own store: up to 6 candidate products (name, photos,
 * price, a 0..1 "same product" score), most likely first. Cached for an hour per piece; capped per day.
 */
export const POST = handler<Ctx>(async (req, user, ctx) => {
  if (!(await sameOrigin())) throw new HttpError(403, "Cross-origin request refused.");
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { fresh?: unknown };
  try {
    return Response.json(await searchMatches(user.id, id, { fresh: body.fresh === true }), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof MatchError) throw new HttpError(e.status, e.message, { reason: e.reason });
    throw e;
  }
});
