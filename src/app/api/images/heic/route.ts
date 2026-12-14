import sharp from "sharp";
import { handler, HttpError, readForm } from "@/lib/wardrobe/http";
import { sameOrigin } from "@/lib/auth/request";
import { HeicDecodeError, heicToJpeg, isHeic } from "@/lib/server/heic";
import { MAX_UPLOAD_BYTES } from "@/lib/wardrobe/storage";

/**
 * POST multipart { file: HEIC } → image/jpeg. Lets browsers that can't decode HEIC (Chrome, Firefox) still show
 * previews and run on-device background removal: the client converts first, then continues as with a JPEG.
 * Nothing is stored; metadata is dropped in the conversion.
 */
export const POST = handler(async (req) => {
  if (!(await sameOrigin())) throw new HttpError(403, "Cross-origin request refused.");
  const form = await readForm(req);
  const f = form.get("file");
  if (!(f instanceof Blob) || f.size === 0) throw new HttpError(400, 'Missing file "file".');
  if (f.size > MAX_UPLOAD_BYTES) throw new HttpError(413, "Image is larger than 25 MB.");
  const buf = Buffer.from(await f.arrayBuffer());
  if (!isHeic(buf)) throw new HttpError(415, "That file isn't a HEIC photo.");
  let jpeg: Buffer;
  try {
    jpeg = await heicToJpeg(buf, 92);
  } catch (e) {
    if (e instanceof HeicDecodeError) throw new HttpError(415, "That HEIC photo couldn't be read. Try exporting it as JPEG.");
    throw e;
  }
  // Same 2000px ceiling the uploads use, so the round trip doesn't ship more pixels than the server keeps.
  jpeg = await sharp(jpeg).resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 90, mozjpeg: true }).toBuffer();
  return new Response(new Uint8Array(jpeg), { headers: { "content-type": "image/jpeg", "cache-control": "no-store" } });
});
