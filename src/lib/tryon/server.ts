import "server-only";
/** App wiring for the try-on service: real DB, disk, sharp. Route handlers import from here. */
import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { db } from "@/lib/db/client";
import { DATA_DIR, UPLOADS_DIR, resolveData } from "@/lib/server/paths";
import { isUserPath } from "@/lib/wardrobe/storage";
import { dailyLimit } from "./core";
import type { PreparedImage, TryOnDeps } from "./service";

const PUBLIC_DIR = path.resolve(process.cwd(), "public");

/** Read a stored image: the user's own uploads, or a bundled /demo/… asset. Anything else is refused. */
export async function loadStoredImage(rel: string, userId: string): Promise<Buffer> {
  if (rel.startsWith("/demo/")) {
    const abs = path.resolve(PUBLIC_DIR, "." + rel);
    if (!abs.startsWith(path.join(PUBLIC_DIR, "demo") + path.sep)) throw new Error("bad demo path");
    return fs.readFile(abs);
  }
  if (!isUserPath(userId, rel)) throw new Error("not this user's file");
  return fs.readFile(resolveData(rel));
}

/**
 * Re-encode for the provider: bake EXIF orientation, drop ALL metadata (sharp strips unless asked to keep it),
 * cap the long edge, flatten transparency onto white (cutouts read best on white for try-on engines).
 */
export async function prepareForAi(bytes: Buffer, kind: "person" | "garment"): Promise<PreparedImage> {
  const edge = kind === "person" ? 1536 : 1024;
  const data = await sharp(bytes, { failOn: "error", limitInputPixels: 80_000_000, density: 144 })
    .rotate()
    .resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: kind === "person" })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
  return { data: data.toString("base64"), mediaType: "image/jpeg" };
}

const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

export async function saveRender(userId: string, key: string, data: Buffer, mediaType: string, folder: "tryon" | "portrait" = "tryon"): Promise<string> {
  let ext = EXT[mediaType];
  let body = data;
  if (!ext) {
    body = await sharp(data).png().toBuffer(); // unknown type: normalise
    ext = "png";
  }
  const dir = path.join(UPLOADS_DIR, userId.replace(/[^a-zA-Z0-9_-]/g, "_"), folder);
  await fs.mkdir(dir, { recursive: true });
  const name = `${key.replace(/[^a-zA-Z0-9]/g, "").slice(0, 16)}-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}.${ext}`;
  await fs.writeFile(path.join(dir, name), body);
  return path.relative(DATA_DIR, path.join(dir, name)).split(path.sep).join("/");
}

export async function exists(rel: string): Promise<boolean> {
  try {
    return (await fs.stat(resolveData(rel))).isFile();
  } catch {
    return false;
  }
}

export function appTryOnDeps(): TryOnDeps {
  return { db, loadImage: loadStoredImage, prepare: prepareForAi, saveRender, exists, now: Date.now, limit: dailyLimit() };
}
