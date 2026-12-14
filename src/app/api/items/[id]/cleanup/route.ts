import { handler, HttpError } from "@/lib/wardrobe/http";
import { getItem, updateItem } from "@/lib/wardrobe/queries";
import { deleteStored, isUserPath, readStored, saveImage } from "@/lib/wardrobe/storage";
import { cleanupPhoto } from "@/lib/wardrobe/cleanup";
import { sameOrigin } from "@/lib/auth/request";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST — AI clean-up of a piece's own photo (upright product shot, background removed) as its cutout.
 * The photo itself stays as the original, so "Use my photo" (DELETE /cutout) undoes it.
 */
export const POST = handler<Ctx>(async (_req, user, ctx) => {
  if (!(await sameOrigin())) throw new HttpError(403, "Cross-origin request refused.");
  const { id } = await ctx.params;
  const item = getItem(user.id, id);
  if (!item) throw new HttpError(404, "Item not found.");
  if (!item.originalImage || !isUserPath(user.id, item.originalImage)) throw new HttpError(422, "This piece has no photo to clean up.");
  const out = await cleanupPhoto(user.id, await readStored(item.originalImage));
  if (!out.ok) throw new HttpError(out.reason === "cap" ? 429 : out.reason === "unavailable" ? 503 : 502, out.message, { reason: out.reason });
  const rel = await saveImage(user.id, out.cutout, "cutout", id);
  const previous = item.cutoutImage;
  const updated = updateItem(user.id, id, { cutoutImage: rel });
  await deleteStored(user.id, previous);
  return Response.json({ item: updated });
});
