import { fileField, handler, readForm } from "@/lib/wardrobe/http";
import { ingestImage } from "@/lib/wardrobe/ingest";

/**
 * POST multipart { original: image, cutout?: PNG (browser background removal), clean?: "1" (AI clean-up) }
 * → saves the photo, AI-tags it, makes the cutout (browser's, or an AI clean-up), creates a pending_review item.
 * Used by single + bulk upload. `cleanup` in the response says whether the AI clean-up happened.
 */
export const POST = handler(async (req, user) => {
  const form = await readForm(req);
  const original = await fileField(form, "original", true);
  const cutout = await fileField(form, "cutout");
  const cleanup = form.get("clean") === "1";
  const res = await ingestImage(user.id, { original, cutout, cleanup });
  return Response.json(res, { status: 201 });
});
