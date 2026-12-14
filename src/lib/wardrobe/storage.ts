import "server-only";
/**
 * Image storage for wardrobe uploads. Everything lives under UPLOADS_DIR/<userId>/ and is referenced in the DB
 * by its path relative to DATA_DIR (e.g. "uploads/dev-user/itm_ab12-original.webp"). Served by /api/files/….
 */
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { DATA_DIR, UPLOADS_DIR, resolveData } from "@/lib/server/paths";
import { cleanAlpha, padBox } from "./matte";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const MAX_EDGE = 2000;

export type ImageKind = "original" | "cutout" | "crop";

function safeSegment(s: string): string {
  const clean = s.replace(/[^a-zA-Z0-9_-]/g, "_");
  if (!clean || clean === "." || clean === "..") throw new Error("invalid path segment");
  return clean;
}

/** Relative (to DATA_DIR) folder for a user's uploads. */
export function userUploadsRel(userId: string): string {
  return path.relative(DATA_DIR, path.join(UPLOADS_DIR, safeSegment(userId))).split(path.sep).join("/");
}

/** True when a stored relative path belongs to this user's uploads folder (and stays inside DATA_DIR). */
export function isUserPath(userId: string, rel: string): boolean {
  if (!rel || rel.includes("\0")) return false;
  try {
    const abs = resolveData(rel);
    const root = path.join(UPLOADS_DIR, safeSegment(userId)) + path.sep;
    return abs.startsWith(root);
  } catch {
    return false;
  }
}

function randomName(): string {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export class InvalidImageError extends Error {}

/**
 * Normalise an uploaded image: honour EXIF orientation, strip all metadata (sharp drops it unless asked to keep it),
 * cap the long edge at 2000px. Cutouts keep transparency as PNG; everything else becomes WebP.
 */
export async function normaliseImage(input: Buffer, kind: ImageKind): Promise<{ data: Buffer; ext: "png" | "webp" }> {
  if (input.byteLength > MAX_UPLOAD_BYTES) throw new InvalidImageError("Image is larger than 25 MB.");
  let img: ReturnType<typeof sharp>;
  try {
    img = sharp(input, { failOn: "error", limitInputPixels: 80_000_000 });
    const meta = await img.metadata();
    if (!meta.width || !meta.height) throw new Error("no dimensions");
  } catch {
    throw new InvalidImageError("That file doesn't look like an image we can read.");
  }
  const pipeline = img.rotate().resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true });
  if (kind === "cutout") return { data: await tidyCutout(pipeline), ext: "png" };
  return { data: await pipeline.webp({ quality: 86 }).toBuffer(), ext: "webp" };
}

/**
 * Cutouts (browser background removal or AI clean-up): drop stray fragments the remover left (hanger bits,
 * bed-sheet scraps), fill pinholes, and trim to the garment with a small margin. Falls back to the plain PNG if
 * nothing opaque is left, so a bad mask never destroys the upload.
 */
async function tidyCutout(pipeline: ReturnType<typeof sharp>): Promise<Buffer> {
  const { data, info } = await pipeline.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const raw = { raw: { width: info.width, height: info.height, channels: 4 as const } };
  const box = cleanAlpha(data, info.width, info.height);
  const out = sharp(data, raw);
  if (box) out.extract(padBox(box, info.width, info.height, 0.03));
  return out.png({ compressionLevel: 9, palette: false }).toBuffer();
}

/** Save an image for a user. Returns the DB-storable relative path. */
export async function saveImage(userId: string, input: Buffer, kind: ImageKind, baseName?: string): Promise<string> {
  const { data, ext } = await normaliseImage(input, kind);
  const dirRel = userUploadsRel(userId);
  const name = `${baseName ? safeSegment(baseName) : randomName()}-${kind}-${randomName().slice(0, 6)}.${ext}`;
  const rel = `${dirRel}/${name}`;
  const abs = resolveData(rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, data);
  return rel;
}

export async function readStored(rel: string): Promise<Buffer> {
  return fs.readFile(resolveData(rel));
}

/** Delete a stored file if (and only if) it is inside this user's uploads. Ignores demo paths and missing files. */
export async function deleteStored(userId: string, rel: string | null | undefined): Promise<void> {
  if (!rel || !isUserPath(userId, rel)) return;
  await fs.rm(resolveData(rel), { force: true });
}

export type NormBox = { x: number; y: number; width: number; height: number };

/** Crop normalised (0..1) boxes out of an image with padding. Returns one entry per box (null if too small). */
export async function cropBoxes(input: Buffer, boxes: NormBox[], pad = 0.06): Promise<(Buffer | null)[]> {
  const base = sharp(input).rotate();
  const { data, info } = await base.toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height;
  const out: (Buffer | null)[] = [];
  for (const b of boxes) {
    const clamp = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
    const x0 = clamp(b.x - b.width * pad), y0 = clamp(b.y - b.height * pad);
    const x1 = clamp(b.x + b.width * (1 + pad)), y1 = clamp(b.y + b.height * (1 + pad));
    const left = Math.round(x0 * W), top = Math.round(y0 * H);
    const width = Math.round((x1 - x0) * W), height = Math.round((y1 - y0) * H);
    if (width < 24 || height < 24) {
      out.push(null);
      continue;
    }
    out.push(await sharp(data).extract({ left, top, width: Math.min(width, W - left), height: Math.min(height, H - top) }).png().toBuffer());
  }
  return out;
}

/** Downscaled JPEG (transparent areas flattened to white) for sending to the tagger. */
export async function toAiImage(input: Buffer, maxEdge = 1280): Promise<{ base64: string; mediaType: "image/jpeg" }> {
  const data = await sharp(input)
    .rotate()
    .resize({ width: maxEdge, height: maxEdge, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 85 })
    .toBuffer();
  return { base64: data.toString("base64"), mediaType: "image/jpeg" };
}

export function contentTypeFor(rel: string): string {
  const ext = path.extname(rel).toLowerCase();
  return (
    { ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".avif": "image/avif" }[ext] ??
    "application/octet-stream"
  );
}
