import "server-only";
/**
 * AI photo clean-up for wardrobe pieces. A phone photo of a shirt on a bed (sideways, hanger, sheets, feet in frame)
 * becomes an upright, centred product shot on one flat background (Gemini image model), which ./matte turns into a
 * transparent cutout with clean edges. The user's own photo is kept as the item's original; the clean-up is its
 * cutout, so "Use my photo" is just removing the cutout.
 *
 *   cleanupAvailable()                 // Gemini key configured?
 *   cleanupPhoto(userId, photoBytes)   // → { ok, cutout PNG } | { ok: false, reason, message }
 *
 * Counts against the shared daily render cap (ATELIER_RENDER_DAILY_LIMIT) with try-on and the portrait.
 */
import sharp from "sharp";
import { db } from "@/lib/db/client";
import { AiRequestError, AiResponseError, AiUnavailableError, generatePortrait, portraitAvailable } from "@/lib/ai/provider";
import { geminiImageModel } from "@/lib/ai/config";
import { dailyLimit } from "@/lib/tryon/core";
import { usedToday } from "@/lib/tryon/service";
import { chooseKey, cleanAlpha, greenShare, matteFromChromaKey, matteFromPlainBackground, padBox, type ChromaKey } from "./matte";

export type CleanupOutcome =
  | { ok: true; cutout: Buffer }
  | { ok: false; reason: "unavailable" | "cap" | "failed"; message: string };

export const cleanupAvailable = (): boolean => portraitAvailable();

export function cleanupPrompt(background: string): string {
  return `Product photo clean-up for a personal wardrobe app. Recreate THIS exact clothing item or accessory as a clean e-commerce product photo.
- Keep the item identical: same colour and shade, fabric texture and weave, collar or neckline, buttons, placket, pockets, prints, ribbing, hems and proportions. Do not add, remove or invent details. Do not invent or sharpen logos or label text you cannot clearly read.
- Upright and centred, seen straight from the front: tops and dresses with the neckline at the top, trousers and skirts with the waistband at the top, shoes and bags in a standard catalogue view. Show the whole item with a clear margin of empty background on every side (about 6% of the image).
- Remove everything that is not the item: hanger, bed sheet, floor, furniture, feet, hands, other clothes.
- Lay it flat and neat: smooth out the creases from lying on a bed, but keep its real shape and fit.
- Background: ${background}, one flat, even colour from edge to edge. No shadow, no drop shadow, no reflection, no gradient, no floor line, no props. The item itself keeps its real colours: white stays white, black stays black, and no background colour tints it.`;
}

/** Share of clearly green pixels in the photo's centre, where the garment almost always is. */
async function centreGreen(jpeg: Buffer): Promise<number> {
  const meta = await sharp(jpeg).metadata();
  const w = meta.width ?? 1, h = meta.height ?? 1;
  const { data } = await sharp(jpeg)
    .extract({ left: Math.round(w * 0.25), top: Math.round(h * 0.25), width: Math.max(1, Math.round(w * 0.5)), height: Math.max(1, Math.round(h * 0.5)) })
    .resize(64, 64, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return greenShare(data, 3);
}

/**
 * Render (any format) on a chroma-key background → trimmed transparent PNG, or null if the result isn't usable.
 * If the model ignored the key colour, the plain-background matte (border colour flood fill) is the fallback.
 */
export async function renderToCutout(render: Buffer, key: ChromaKey): Promise<Buffer | null> {
  const { data, info } = await sharp(render).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (!matteFromChromaKey(data, info.width, info.height, key)) matteFromPlainBackground(data, info.width, info.height);
  const box = cleanAlpha(data, info.width, info.height);
  if (!box) return null;
  // Sanity: a usable product shot covers a reasonable part of the frame (not a sliver, not the whole image).
  const coverage = (box.width * box.height) / (info.width * info.height);
  if (coverage < 0.04) return null;
  const crop = padBox(box, info.width, info.height, 0.03);
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).extract(crop).png({ compressionLevel: 9 }).toBuffer();
}

export async function cleanupPhoto(userId: string, photo: Buffer, now = Date.now()): Promise<CleanupOutcome> {
  if (!cleanupAvailable()) return { ok: false, reason: "unavailable", message: "Photo clean-up needs a Gemini key." };
  const limit = dailyLimit();
  if (usedToday(db, userId, now) >= limit) {
    return { ok: false, reason: "cap", message: `That's today's ${limit} AI renders, so this photo wasn't cleaned up. The counter resets at midnight.` };
  }
  let input: Buffer;
  try {
    input = await sharp(photo, { failOn: "error", limitInputPixels: 80_000_000 })
      .rotate()
      .resize(1536, 1536, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer();
  } catch {
    return { ok: false, reason: "failed", message: "That photo couldn't be read for clean-up." };
  }
  const bg = chooseKey(await centreGreen(input));
  try {
    const out = await generatePortrait({
      task: "cleanup",
      model: geminiImageModel(),
      aspectRatio: "3:4",
      parts: [
        { type: "text", text: cleanupPrompt(bg.name) },
        { type: "image", mediaType: "image/jpeg", data: input.toString("base64") },
      ],
    });
    const cutout = await renderToCutout(out.data, bg);
    if (!cutout) return { ok: false, reason: "failed", message: "The clean-up didn't come out right, so your photo is used as is." };
    return { ok: true, cutout };
  } catch (e) {
    if (e instanceof AiUnavailableError) return { ok: false, reason: "unavailable", message: "Photo clean-up needs a Gemini key." };
    if (e instanceof AiRequestError && e.kind === "rate_limit") return { ok: false, reason: "failed", message: "Gemini is busy, so this photo wasn't cleaned up. Try “Clean up photo” again in a minute." };
    if (e instanceof AiRequestError || e instanceof AiResponseError) return { ok: false, reason: "failed", message: "The clean-up didn't work this time, so your photo is used as is." };
    console.error("[cleanup]", e);
    return { ok: false, reason: "failed", message: "The clean-up didn't work this time, so your photo is used as is." };
  }
}
