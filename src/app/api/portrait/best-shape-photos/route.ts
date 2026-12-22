import { connection } from "next/server";
import sharp, { type OutputInfo } from "sharp";
import fs from "node:fs/promises";
import { db } from "@/lib/db/client";
import { resolveData } from "@/lib/server/paths";
import { sameOrigin } from "@/lib/auth/request";
import { forgetBestShapeRenders } from "@/lib/portrait/best-shape-service";
import { readableImage } from "@/lib/server/heic";
import { ApiError, json, route } from "@/lib/stylist/http";
import { imageUrl } from "@/lib/wardrobe/constants";
import { putBestPhoto, removeBestPhoto, isBestPhotoKind } from "@/lib/portrait/best-shape-photos";
import { bestShapeDir, bestShapePhotoPaths } from "@/lib/portrait/server";
import { BEST_PHOTO_KINDS } from "@/lib/portrait/best-shape-copy";
import { ratioFor } from "@/lib/portrait/best-shape";

const MAX_BYTES = 25 * 1024 * 1024;

/** Delete the pictures made from the old photos (they show the person's body); the rows stay for the daily count. */
const forgetRenders = (userId: string) =>
  forgetBestShapeRenders(db, userId, async (rel) => {
    try {
      await fs.unlink(resolveData(rel));
      return true;
    } catch {
      return false;
    }
  });

async function listing(userId: string) {
  const photos = await bestShapePhotoPaths(userId);
  return {
    photos: Object.fromEntries(BEST_PHOTO_KINDS.map((k) => [k, imageUrl(photos[k]?.path)])),
    ratio: photos.front ? ratioFor(photos.front.width, photos.front.height) : "3:4",
  };
}

/** GET → { photos: { front, left, right, back: url | null }, ratio } */
export const GET = route(async (_req, user) => {
  await connection();
  return json(await listing(user.id));
});

/**
 * POST multipart { kind: front | left | right | back, file } → { photos, ratio }.
 * Re-encoded with sharp like every profile photo: auto-rotated, resized, and ALL metadata (EXIF, GPS, XMP, ICC)
 * stripped. HEIC is converted. Stored in the person's own best-shape folder, not as an avatar photo. Replacing a
 * photo deletes the best-shape pictures made from the old set.
 */
export const POST = route(async (req, user) => {
  await connection();
  if (!(await sameOrigin())) throw new ApiError(403, "Cross-origin request refused");
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ApiError(400, "Expected multipart form data");
  }
  const kind = form.get("kind");
  const file = form.get("file");
  if (!isBestPhotoKind(kind)) throw new ApiError(400, "Unknown photo kind");
  if (!(file instanceof File) || file.size === 0) throw new ApiError(400, "No photo attached");
  if (file.size > MAX_BYTES) throw new ApiError(413, "Photo is too large (25 MB max)");
  let out: { data: Buffer; info: OutputInfo };
  try {
    out = await sharp(await readableImage(Buffer.from(await file.arrayBuffer())), { failOn: "error", limitInputPixels: 80_000_000 })
      .rotate()
      .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw new ApiError(415, "That file isn't an image we can read");
  }
  await putBestPhoto(bestShapeDir(user.id), kind, out.data, { width: out.info.width, height: out.info.height });
  await forgetRenders(user.id);
  return json(await listing(user.id));
});

/** DELETE ?kind=front|left|right|back → { photos, ratio }. Also deletes the best-shape pictures made from your photos. */
export const DELETE = route(async (req, user) => {
  await connection();
  if (!(await sameOrigin())) throw new ApiError(403, "Cross-origin request refused");
  const kind = new URL(req.url).searchParams.get("kind");
  if (!isBestPhotoKind(kind)) throw new ApiError(400, "Unknown photo kind");
  await removeBestPhoto(bestShapeDir(user.id), kind);
  await forgetRenders(user.id);
  return json(await listing(user.id));
});
