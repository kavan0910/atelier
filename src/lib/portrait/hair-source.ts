/**
 * The person's head-and-hair crop for hairstyles: `<uploads>/<user>/hair/source-<stamp>.jpg` plus `source.json` naming
 * it and where it came from. One crop at a time. Takes the folder as an argument so it is unit-testable; the API route
 * passes the real one. The crop is cut on the server from the photo the person chose, with the box the browser found
 * (see ./hair-box.ts), so only the head ever goes to the model.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import sharp from "sharp";
import type { Box } from "./hair-box";

/** "own": the photo added in the hairstyles sheet itself (its own file, separate from every avatar photo). */
export type HairSourceFrom = "own" | "face" | "front" | "best";
export type HairSourceEntry = { file: string; from: HairSourceFrom; box: Box; width: number; height: number; sha: string };

const INDEX = "source.json";
const FILE = /^source-[0-9a-z-]+\.jpg$/;
export const isHairFrom = (v: unknown): v is HairSourceFrom => v === "own" || v === "face" || v === "front" || v === "best";

export async function readHairSource(dir: string): Promise<HairSourceEntry | null> {
  try {
    const r = JSON.parse(await fs.readFile(path.join(dir, INDEX), "utf8")) as Partial<HairSourceEntry>;
    if (typeof r.file === "string" && FILE.test(r.file) && isHairFrom(r.from) && Number(r.width) > 0 && Number(r.height) > 0 && r.box && typeof r.sha === "string") {
      return { file: r.file, from: r.from, box: r.box, width: Number(r.width), height: Number(r.height), sha: r.sha };
    }
  } catch {
    /* none yet */
  }
  return null;
}

/** Cut the box out of a photo: auto-rotated, metadata dropped, at most 1536px on the long edge. */
export async function cropToBox(photo: Buffer, box: Box): Promise<{ jpeg: Buffer; width: number; height: number }> {
  const upright = await sharp(photo, { failOn: "error", limitInputPixels: 80_000_000 }).rotate().toBuffer({ resolveWithObject: true });
  const W = upright.info.width;
  const H = upright.info.height;
  const left = Math.max(0, Math.min(W - 1, Math.round(box.x * W)));
  const top = Math.max(0, Math.min(H - 1, Math.round(box.y * H)));
  const width = Math.max(1, Math.min(W - left, Math.round(box.w * W)));
  const height = Math.max(1, Math.min(H - top, Math.round(box.h * H)));
  const out = await sharp(upright.data)
    .extract({ left, top, width, height })
    .resize({ width: 1536, height: 1536, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  return { jpeg: out.data, width: out.info.width, height: out.info.height };
}

const unlinkQuiet = (p: string) => fs.unlink(p).catch(() => undefined);

/** Save the crop (replacing the old one, whose file is deleted). `changed` is false when it is byte-identical. */
export async function putHairSource(dir: string, jpeg: Buffer, meta: { from: HairSourceFrom; box: Box; width: number; height: number }): Promise<{ entry: HairSourceEntry; changed: boolean }> {
  await fs.mkdir(dir, { recursive: true });
  const sha = createHash("sha256").update(jpeg).digest("hex");
  const old = await readHairSource(dir);
  if (old && old.sha === sha) return { entry: old, changed: false };
  const file = `source-${Date.now().toString(36)}-${randomBytes(4).toString("hex")}.jpg`;
  await fs.writeFile(path.join(dir, file), jpeg);
  const entry: HairSourceEntry = { file, from: meta.from, box: meta.box, width: meta.width, height: meta.height, sha };
  const tmp = path.join(dir, `${INDEX}.${process.pid}.${randomBytes(3).toString("hex")}.tmp`);
  await fs.writeFile(tmp, JSON.stringify(entry));
  await fs.rename(tmp, path.join(dir, INDEX));
  if (old) await unlinkQuiet(path.join(dir, old.file));
  return { entry, changed: true };
}

export async function removeHairSource(dir: string): Promise<boolean> {
  const old = await readHairSource(dir);
  if (!old) return false;
  await unlinkQuiet(path.join(dir, INDEX));
  await unlinkQuiet(path.join(dir, old.file));
  return true;
}

// ---- the photo added in the hairstyles sheet ----
// Kept in the hair folder, never in the avatar's face photos: those are portrait references (they are part of the
// portrait cache key and are sent to Gemini with every portrait render), and a hairstyle photo must be neither.

export type HairPhotoEntry = { file: string; width: number; height: number };
const PHOTO_INDEX = "photo.json";
const PHOTO_FILE = /^photo-[0-9a-z-]+\.jpg$/;

export async function readHairPhoto(dir: string): Promise<HairPhotoEntry | null> {
  try {
    const r = JSON.parse(await fs.readFile(path.join(dir, PHOTO_INDEX), "utf8")) as Partial<HairPhotoEntry>;
    if (typeof r.file === "string" && PHOTO_FILE.test(r.file) && Number(r.width) > 0 && Number(r.height) > 0) return { file: r.file, width: Number(r.width), height: Number(r.height) };
  } catch {
    /* none yet */
  }
  return null;
}

/** Save (or replace) the person's hairstyle photo; the old file is deleted. */
export async function putHairPhoto(dir: string, jpeg: Buffer, size: { width: number; height: number }): Promise<HairPhotoEntry> {
  await fs.mkdir(dir, { recursive: true });
  const old = await readHairPhoto(dir);
  const file = `photo-${Date.now().toString(36)}-${randomBytes(4).toString("hex")}.jpg`;
  await fs.writeFile(path.join(dir, file), jpeg);
  const entry: HairPhotoEntry = { file, width: size.width, height: size.height };
  const tmp = path.join(dir, `${PHOTO_INDEX}.${process.pid}.${randomBytes(3).toString("hex")}.tmp`);
  await fs.writeFile(tmp, JSON.stringify(entry));
  await fs.rename(tmp, path.join(dir, PHOTO_INDEX));
  if (old) await unlinkQuiet(path.join(dir, old.file));
  return entry;
}

export async function removeHairPhoto(dir: string): Promise<boolean> {
  const old = await readHairPhoto(dir);
  if (!old) return false;
  await unlinkQuiet(path.join(dir, PHOTO_INDEX));
  await unlinkQuiet(path.join(dir, old.file));
  return true;
}
