import { z } from "zod";
import { handler, HttpError, readJson } from "@/lib/wardrobe/http";
import { listStoresData, removeStore, setStorePaused } from "@/lib/stores/service";

type Ctx = { params: Promise<{ id: string }> };

/** PATCH /api/shop/stores/:id { paused } → StoresData */
export const PATCH = handler<Ctx>(async (req, user, ctx) => {
  const { id } = await ctx.params;
  const { paused } = await readJson(req, z.object({ paused: z.boolean() }));
  if (!setStorePaused(user.id, id, paused)) throw new HttpError(404, "Store not found.");
  return Response.json(listStoresData(user.id), { headers: { "cache-control": "no-store" } });
});

/** DELETE /api/shop/stores/:id → StoresData (its picks go too; wishlisted items stay in the wishlist). */
export const DELETE = handler<Ctx>(async (_req, user, ctx) => {
  const { id } = await ctx.params;
  if (!removeStore(user.id, id)) throw new HttpError(404, "Store not found.");
  return Response.json(listStoresData(user.id), { headers: { "cache-control": "no-store" } });
});
