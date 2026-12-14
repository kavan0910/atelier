import { fileField, handler, HttpError, readForm } from "@/lib/wardrobe/http";
import { ingestImage } from "@/lib/wardrobe/ingest";
import { cropBoxes, normaliseImage } from "@/lib/wardrobe/storage";
import { detectGarments } from "@/lib/wardrobe/tagger";
import { aiPrefs } from "@/lib/ai/preferences";

/**
 * POST multipart { photo } — outfit / mirror photo. The AI lists garments with normalised boxes; each crop
 * (with padding) becomes its own pending_review item. The full photo itself is not stored.
 */
export const POST = handler(async (req, user) => {
  const form = await readForm(req);
  const raw = await fileField(form, "photo", true);
  const { data: photo } = await normaliseImage(raw, "original"); // rotate + strip EXIF before anything else
  const detected = await detectGarments(photo, aiPrefs(user.id).text);
  if (!detected.ok) throw new HttpError(detected.reason === "no_key" ? 503 : 422, detected.message, { reason: detected.reason });
  if (!detected.garments.length) throw new HttpError(422, "Couldn't spot any garments in that photo. Try a brighter, full-length shot.");
  const crops = await cropBoxes(photo, detected.garments.map((g) => g.box));
  const results = [];
  // Sequential: keeps memory and API concurrency low for a single request.
  for (let i = 0; i < crops.length; i++) {
    const g = detected.garments[i];
    const crop = crops[i];
    if (!crop) continue;
    results.push(await ingestImage(user.id, { original: crop, hint: g.label, fallbackGroup: g.categoryGroup, fallbackName: g.label }));
  }
  if (!results.length) throw new HttpError(422, "The garments in that photo were too small to cut out.");
  return Response.json({ items: results.map((r) => r.item), ai: results.find((r) => !r.ai.ok)?.ai ?? { ok: true } }, { status: 201 });
});
