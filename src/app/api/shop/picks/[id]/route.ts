import { z } from "zod";
import { handler, HttpError, readJson } from "@/lib/wardrobe/http";
import { dismissPick, listStoresData, PickNotFoundError, restorePick, wishlistPick } from "@/lib/stores/service";

type Ctx = { params: Promise<{ id: string }> };

const Body = z.object({ action: z.enum(["wishlist", "dismiss", "restore"]) });

/** POST /api/shop/picks/:id { action } → { data, itemId? }. wishlist = into the wishlist + price tracking. */
export const POST = handler<Ctx>(async (req, user, ctx) => {
  const { id } = await ctx.params;
  const { action } = await readJson(req, Body);
  try {
    let itemId: string | undefined;
    if (action === "wishlist") itemId = (await wishlistPick(user.id, id)).id;
    else if (action === "dismiss") dismissPick(user.id, id);
    else restorePick(user.id, id);
    return Response.json({ data: listStoresData(user.id), itemId }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof PickNotFoundError) throw new HttpError(404, e.message);
    throw e;
  }
});
