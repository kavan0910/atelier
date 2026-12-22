import { connection } from "next/server";
import fs from "node:fs/promises";
import { z } from "zod";
import sharp from "sharp";
import { readableImage } from "@/lib/server/heic";
import { db } from "@/lib/db/client";
import { sameOrigin } from "@/lib/auth/request";
import { resolveData } from "@/lib/server/paths";
import { ApiError, body, json, route } from "@/lib/stylist/http";
import { imageUrl } from "@/lib/wardrobe/constants";
import { normaliseBox } from "@/lib/portrait/hair-box";
import { cropToBox, putHairPhoto, putHairSource, removeHairPhoto, removeHairSource } from "@/lib/portrait/hair-source";
import { forgetHairRenders } from "@/lib/portrait/hair-service";
import { appPortraitDeps, hairCandidates, hairDir, hairSourcePath } from "@/lib/portrait/server";

const Body = z.object({
  from: z.enum(["own", "face", "front", "best"]),
  box: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }),
});

/** Delete the pictures made from the old crop (they show the person's head); the rows stay for the daily count. */
const forgetRenders = (userId: string) =>
  forgetHairRenders(db, userId, async (rel) => {
    try {
      await fs.unlink(resolveData(rel));
      return true;
    } catch {
      return false;
    }
  });

const MAX_BYTES = 25 * 1024 * 1024;

/**
 * POST multipart { file } → { photoUrl }: the photo added in the hairstyles sheet. Stored in the person's hair folder,
 * never among the avatar's face photos (those are portrait references). Re-encoded with sharp (auto-rotated, resized,
 * ALL metadata stripped; HEIC converted). A new photo means a new crop: the old crop and the pictures made from it
 * are deleted.
 */
async function uploadPhoto(req: Request, userId: string) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ApiError(400, "Expected multipart form data");
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) throw new ApiError(400, "No photo attached");
  if (file.size > MAX_BYTES) throw new ApiError(413, "Photo is too large (25 MB max)");
  let out: { data: Buffer; info: { width: number; height: number } };
  try {
    out = await sharp(await readableImage(Buffer.from(await file.arrayBuffer())), { failOn: "error", limitInputPixels: 80_000_000 })
      .rotate()
      .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw new ApiError(415, "That file isn't an image we can read");
  }
  await putHairPhoto(hairDir(userId), out.data, { width: out.info.width, height: out.info.height });
  await removeHairSource(hairDir(userId));
  await forgetRenders(userId);
  const own = (await hairCandidates(userId)).find((c) => c.from === "own");
  return json({ photoUrl: imageUrl(own?.path) });
}

/**
 * POST { from: "own" | "face" | "front" | "best", box: {x, y, w, h} (0..1 of the photo) } → { sourceUrl, changed }.
 * The server cuts the head-and-hair crop itself from the photo the person chose (so a made-up box can't read anything
 * but their own photo), re-encoded with metadata dropped. A new crop deletes the pictures made from the old one.
 */
export const POST = route(async (req, user) => {
  await connection();
  if (!(await sameOrigin())) throw new ApiError(403, "Cross-origin request refused");
  if (req.headers.get("content-type")?.includes("multipart/form-data")) return uploadPhoto(req, user.id);
  const input = await body(req, Body);
  const box = normaliseBox(input.box);
  if (!box) throw new ApiError(400, "That crop isn't inside your photo.");
  const photo = (await hairCandidates(user.id)).find((c) => c.from === input.from);
  if (!photo) throw new ApiError(409, "That photo isn't there any more. Choose your photo again.");
  let crop: Awaited<ReturnType<typeof cropToBox>>;
  try {
    crop = await cropToBox(await appPortraitDeps().loadImage(photo.path, user.id), box);
  } catch {
    throw new ApiError(415, "That photo couldn't be read. Try another one.");
  }
  const { changed } = await putHairSource(hairDir(user.id), crop.jpeg, { from: input.from, box, width: crop.width, height: crop.height });
  if (changed) await forgetRenders(user.id);
  return json({ sourceUrl: imageUrl((await hairSourcePath(user.id))?.path), changed });
});

/** DELETE → removes the head crop, the photo added in the hairstyles sheet, and the hairstyle pictures made from them. */
export const DELETE = route(async (_req, user) => {
  await connection();
  if (!(await sameOrigin())) throw new ApiError(403, "Cross-origin request refused");
  await removeHairSource(hairDir(user.id));
  await removeHairPhoto(hairDir(user.id));
  await forgetRenders(user.id);
  return json({ sourceUrl: null });
});
