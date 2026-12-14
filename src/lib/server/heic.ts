import "server-only";
import sharp from "sharp";

/**
 * HEIC/HEIF support (iPhone photos). sharp's prebuilt libvips reads AVIF but not HEVC-coded HEIC, so we decode
 * HEIC with libheif (WASM, via heic-decode) and hand the raw pixels to sharp. libheif applies the container's
 * rotation/mirror boxes, so the result is already upright; no metadata survives the conversion.
 */

// ISO-BMFF major/compatible brands that mean HEVC-coded HEIF. "mif1"/"msf1" are generic and also used by AVIF,
// so for those we look at the compatible brands to tell the two apart.
const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs"]);
const GENERIC_BRANDS = new Set(["mif1", "msf1"]);
const AVIF_BRANDS = new Set(["avif", "avis"]);
const MAX_PIXELS = 80_000_000; // same ceiling the rest of the app gives sharp

function brands(buf: Uint8Array): { major: string; compatible: string[] } | null {
  if (buf.byteLength < 16) return null;
  const ascii = (o: number) => String.fromCharCode(buf[o], buf[o + 1], buf[o + 2], buf[o + 3]);
  if (ascii(4) !== "ftyp") return null;
  const boxSize = ((buf[0] << 24) | (buf[1] << 16) | (buf[2] << 8) | buf[3]) >>> 0;
  const end = Math.min(boxSize || 16, buf.byteLength, 256);
  const compatible: string[] = [];
  for (let o = 16; o + 4 <= end; o += 4) compatible.push(ascii(o));
  return { major: ascii(8), compatible };
}

/** True for HEVC-coded HEIC/HEIF bytes (not AVIF, which sharp already reads). */
export function isHeic(buf: Uint8Array): boolean {
  const b = brands(buf);
  if (!b) return false;
  if (HEIC_BRANDS.has(b.major)) return true;
  if (AVIF_BRANDS.has(b.major)) return false;
  if (GENERIC_BRANDS.has(b.major)) {
    if (b.compatible.some((c) => AVIF_BRANDS.has(c))) return false;
    return b.compatible.some((c) => HEIC_BRANDS.has(c));
  }
  return false;
}

export class HeicDecodeError extends Error {}

/** Decode HEIC to a high-quality JPEG. Throws HeicDecodeError if the file can't be decoded. */
export async function heicToJpeg(buf: Buffer, quality = 95): Promise<Buffer> {
  let image: { width: number; height: number; data: Uint8ClampedArray };
  try {
    const { default: decode } = await import("heic-decode");
    image = await decode({ buffer: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) });
  } catch (e) {
    throw new HeicDecodeError(`HEIC decode failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  const { width, height, data } = image;
  if (!width || !height || width * height > MAX_PIXELS) throw new HeicDecodeError("HEIC image has unusable dimensions");
  return sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), { raw: { width, height, channels: 4 } })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality, mozjpeg: true })
    .toBuffer();
}

/**
 * Pass-through for formats sharp reads; HEIC is converted to JPEG first. Use on every raw upload before sharp.
 * Undecodable HEIC is returned unchanged so the caller's normal "can't read this image" handling applies.
 */
export async function readableImage(buf: Buffer): Promise<Buffer> {
  if (!isHeic(buf)) return buf;
  try {
    return await heicToJpeg(buf);
  } catch (e) {
    console.warn("[heic]", e instanceof Error ? e.message : e);
    return buf;
  }
}
