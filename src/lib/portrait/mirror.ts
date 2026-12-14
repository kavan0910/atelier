/**
 * Mirror a portrait frame horizontally (no AI call): Economy makes the right-facing angles from the left ones.
 * Keeps the format (PNG stays PNG, anything else becomes a high-quality JPEG). Not server-only so tests can run it.
 */
import sharp from "sharp";

export async function mirrorImage(data: Buffer, mediaType: string): Promise<{ data: Buffer; mediaType: string }> {
  const img = sharp(data).flop();
  if (mediaType === "image/png") return { data: await img.png().toBuffer(), mediaType };
  if (mediaType === "image/webp") return { data: await img.webp({ quality: 92 }).toBuffer(), mediaType };
  return { data: await img.jpeg({ quality: 92 }).toBuffer(), mediaType: "image/jpeg" };
}

/** A small JPEG for a vision check (the facing check reads 256px wide; tokens scale with pixels). */
export async function thumbnail(data: Buffer, width = 256): Promise<Buffer> {
  return sharp(data).resize({ width, withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer();
}
