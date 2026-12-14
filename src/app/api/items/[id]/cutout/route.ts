import { fileField, handler, HttpError, readForm } from "@/lib/wardrobe/http";
import { getItem, updateItem } from "@/lib/wardrobe/queries";
import { deleteStored, saveImage } from "@/lib/wardrobe/storage";

type Ctx = { params: Promise<{ id: string }> };

/** POST multipart { cutout: PNG } — attach a browser-made background-removed image to an item. */
export const POST = handler<Ctx>(async (req, user, ctx) => {
  const { id } = await ctx.params;
  const item = getItem(user.id, id);
  if (!item) throw new HttpError(404, "Item not found.");
  const form = await readForm(req);
  const buf = await fileField(form, "cutout", true);
  const rel = await saveImage(user.id, buf, "cutout", id);
  const previous = item.cutoutImage;
  const updated = updateItem(user.id, id, { cutoutImage: rel });
  await deleteStored(user.id, previous);
  return Response.json({ item: updated });
});

/** DELETE — drop the cutout and fall back to the original photo. */
export const DELETE = handler<Ctx>(async (_req, user, ctx) => {
  const { id } = await ctx.params;
  const item = getItem(user.id, id);
  if (!item) throw new HttpError(404, "Item not found.");
  const updated = updateItem(user.id, id, { cutoutImage: null });
  await deleteStored(user.id, item.cutoutImage);
  return Response.json({ item: updated });
});
