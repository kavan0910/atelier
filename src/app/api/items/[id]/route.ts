import { handler, HttpError, readJson } from "@/lib/wardrobe/http";
import { deleteItemRow, getItem, getSetMembers, updateItem } from "@/lib/wardrobe/queries";
import { ItemPatchSchema } from "@/lib/wardrobe/schemas";
import { deleteStored } from "@/lib/wardrobe/storage";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handler<Ctx>(async (_req, user, ctx) => {
  const { id } = await ctx.params;
  const item = getItem(user.id, id);
  if (!item) throw new HttpError(404, "Item not found.");
  const set = item.setId ? getSetMembers(user.id, item.setId).filter((m) => m.id !== id) : [];
  return Response.json({ item, set }, { headers: { "cache-control": "no-store" } });
});

export const PATCH = handler<Ctx>(async (req, user, ctx) => {
  const { id } = await ctx.params;
  const patch = await readJson(req, ItemPatchSchema);
  if (!getItem(user.id, id)) throw new HttpError(404, "Item not found.");
  const item = updateItem(user.id, id, patch);
  return Response.json({ item });
});

export const DELETE = handler<Ctx>(async (_req, user, ctx) => {
  const { id } = await ctx.params;
  const row = deleteItemRow(user.id, id);
  if (!row) throw new HttpError(404, "Item not found.");
  await Promise.all([deleteStored(user.id, row.originalImage), deleteStored(user.id, row.cutoutImage)]);
  return Response.json({ ok: true });
});
