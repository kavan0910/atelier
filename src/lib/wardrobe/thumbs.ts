import "server-only";
/**
 * Screen-sized copies of stored photos. A cutout is ~1 MB of PNG at full size; the rail and grid only need a few
 * hundred pixels, so `/api/files/…?w=640` serves a WebP resized to that width (alpha kept), made once on first
 * request and kept on disk. Widths are a fixed set so the cache stays bounded. The copies live in
 * <data>/cache/thumbs (outside uploads/, so they're not in the iCloud backup) and are rebuilt if the source changes.
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { DATA_DIR, resolveData } from "@/lib/server/paths";

export const THUMB_WIDTHS = [320, 640, 960] as const;
export type ThumbWidth = (typeof THUMB_WIDTHS)[number];
const THUMB_DIR = path.join(DATA_DIR, "cache", "thumbs");

/** The width to serve for a `?w=` value: the smallest allowed width at least that big, or null (serve the original). */
export function thumbWidth(raw: string | null): ThumbWidth | null {
  const w = Number(raw);
  if (!raw || !Number.isFinite(w) || w <= 0) return null;
  return THUMB_WIDTHS.find((t) => t >= w) ?? THUMB_WIDTHS[THUMB_WIDTHS.length - 1];
}

export const isResizable = (rel: string) => /\.(png|jpe?g|webp)$/i.test(rel);

const inflight = new Map<string, Promise<Buffer>>();

/** WebP of `rel` at `width` (never upscaled). Cached on disk, keyed by path, size and mtime of the source. */
export async function thumbnail(rel: string, width: ThumbWidth, src: { size: number; mtimeMs: number }): Promise<Buffer> {
  const key = createHash("sha256").update(`${rel}\0${src.size}\0${Math.floor(src.mtimeMs)}\0${width}\0v4`).digest("hex").slice(0, 40);
  const file = path.join(THUMB_DIR, `${key}.webp`);
  try {
    return await fs.readFile(file);
  } catch {
    /* not made yet */
  }
  const running = inflight.get(key);
  if (running) return running;
  const job = (async () => {
    // Cutouts (transparent backgrounds) are trimmed to the garment, so it sits flush on a shelf or hangs right from
    // a hook; photos are never trimmed.
    const img = sharp(resolveData(rel)).rotate();
    const meta = await img.metadata();
    let base = img;
    if (meta.hasAlpha) {
      const corner = await sharp(resolveData(rel)).extract({ left: 0, top: 0, width: 1, height: 1 }).ensureAlpha().raw().toBuffer();
      if (corner[3] < 16) base = sharp(await img.trim({ threshold: 40 }).toBuffer()); // 40: ignores the faint shadow a clean-up leaves
    }
    const out = await base.resize({ width, withoutEnlargement: true }).webp({ quality: 82, alphaQuality: 90, effort: 4 }).toBuffer();
    await fs.mkdir(THUMB_DIR, { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, out);
    await fs.rename(tmp, file);
    return out;
  })().finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}
