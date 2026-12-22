/**
 * The person's best-shape photos: `<uploads>/<user>/best-shape/<kind>-<stamp>.jpg` plus `index.json` naming the
 * current file and size of each. A separate set from the avatar's body photos (nothing here touches `profiles`),
 * so no database change. Takes the folder as an argument so it is unit-testable; the API route passes the real one.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { BEST_PHOTO_KINDS, type BestPhotoKind } from "./best-shape-copy";

export type BestPhotoEntry = { file: string; width: number; height: number };
export type BestPhotoIndex = Partial<Record<BestPhotoKind, BestPhotoEntry>>;

const INDEX = "index.json";
const FILE = /^(front|left|right|back)-[0-9a-z-]+\.jpg$/;

export const isBestPhotoKind = (v: unknown): v is BestPhotoKind => typeof v === "string" && (BEST_PHOTO_KINDS as readonly string[]).includes(v);

export async function readBestPhotos(dir: string): Promise<BestPhotoIndex> {
  try {
    const raw = JSON.parse(await fs.readFile(path.join(dir, INDEX), "utf8")) as Record<string, unknown>;
    const out: BestPhotoIndex = {};
    for (const k of BEST_PHOTO_KINDS) {
      const e = raw[k] as Partial<BestPhotoEntry> | undefined;
      // Only plain file names inside this folder, never a path.
      if (e && typeof e.file === "string" && FILE.test(e.file) && e.file.startsWith(k) && Number(e.width) > 0 && Number(e.height) > 0) {
        out[k] = { file: e.file, width: Number(e.width), height: Number(e.height) };
      }
    }
    return out;
  } catch {
    return {};
  }
}

async function writeIndex(dir: string, idx: BestPhotoIndex): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `${INDEX}.${process.pid}.${randomBytes(3).toString("hex")}.tmp`);
  await fs.writeFile(tmp, JSON.stringify(idx));
  await fs.rename(tmp, path.join(dir, INDEX));
}

const unlinkQuiet = (p: string) => fs.unlink(p).catch(() => undefined);

/** Save (or replace) one photo; the previous file for that kind is deleted. Returns the new index. */
export async function putBestPhoto(dir: string, kind: BestPhotoKind, jpeg: Buffer, size: { width: number; height: number }): Promise<BestPhotoIndex> {
  await fs.mkdir(dir, { recursive: true });
  const idx = await readBestPhotos(dir);
  const file = `${kind}-${Date.now().toString(36)}-${randomBytes(4).toString("hex")}.jpg`;
  await fs.writeFile(path.join(dir, file), jpeg);
  const old = idx[kind];
  idx[kind] = { file, width: size.width, height: size.height };
  await writeIndex(dir, idx);
  if (old) await unlinkQuiet(path.join(dir, old.file));
  return idx;
}

/** Delete one photo. Removing the front photo keeps the others (they just aren't used until there is a front). */
export async function removeBestPhoto(dir: string, kind: BestPhotoKind): Promise<BestPhotoIndex> {
  const idx = await readBestPhotos(dir);
  const old = idx[kind];
  if (!old) return idx;
  delete idx[kind];
  await writeIndex(dir, idx);
  await unlinkQuiet(path.join(dir, old.file));
  return idx;
}
