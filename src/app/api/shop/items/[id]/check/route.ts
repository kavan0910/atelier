import { handler, HttpError } from "@/lib/wardrobe/http";
import { checkItemNow } from "@/lib/money/prices";

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/shop/items/:id/check — re-check one wishlist price now (also un-pauses a failing item). */
export const POST = handler<Ctx>(async (_req, user, ctx) => {
  const { id } = await ctx.params;
  const out = await checkItemNow(user.id, id);
  if (!out.ok && "error" in out && out.error === "Item not found.") throw new HttpError(404, out.error);
  return Response.json(out);
});
