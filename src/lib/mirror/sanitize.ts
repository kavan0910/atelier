import "server-only";
import sharp from "sharp";

/**
 * Strip EXIF/GPS/XMP/ICC before anything leaves the server: sharp drops all metadata unless `withMetadata` is
 * called. `.rotate()` bakes the EXIF orientation into pixels first so the photo stays upright.
 */
export async function sanitizeSelfie(bytes: Buffer): Promise<Buffer> {
  return sharp(bytes, { failOn: "error", limitInputPixels: 80_000_000 })
    .rotate()
    .resize({ width: 1400, height: 1400, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer();
}
