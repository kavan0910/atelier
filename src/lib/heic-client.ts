"use client";
/**
 * HEIC/HEIF (iPhone photos) in the browser. Safari decodes HEIC natively; Chrome and Firefox don't, which breaks
 * previews and on-device background removal. For those, the photo is converted to JPEG by /api/images/heic
 * (auth-gated, nothing stored) before the normal flow continues. Never throws: on any failure the original file
 * is returned, and the server still converts HEIC on upload.
 */

/** `accept` value for file inputs: some pickers grey out .heic under a bare image/*. */
export const IMAGE_ACCEPT = "image/*,.heic,.heif";

export function looksHeic(f: File): boolean {
  return /^image\/hei[cf](-sequence)?$/i.test(f.type) || /\.(heic|heif)$/i.test(f.name);
}

/** Image-ish files, including HEIC that some browsers report with an empty type. */
export function isImageFile(f: File): boolean {
  return f.type.startsWith("image/") || looksHeic(f) || (f.type === "" && /\.(jpe?g|png|webp|gif|avif)$/i.test(f.name));
}

async function browserCanDecode(f: Blob): Promise<boolean> {
  try {
    const bmp = await createImageBitmap(f);
    bmp.close();
    return true;
  } catch {
    return false;
  }
}

export async function toBrowserReadable(f: File): Promise<File> {
  if (!looksHeic(f) || (await browserCanDecode(f))) return f;
  try {
    const body = new FormData();
    body.append("file", f);
    const res = await fetch("/api/images/heic", { method: "POST", body });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    return new File([blob], `${f.name.replace(/\.(heic|heif)$/i, "") || "photo"}.jpg`, { type: "image/jpeg", lastModified: f.lastModified });
  } catch (e) {
    console.warn("[atelier] HEIC conversion failed; uploading the original", e);
    return f;
  }
}

/** Convert a batch, a few at a time, preserving order. */
export async function toBrowserReadableAll(files: File[], concurrency = 3): Promise<File[]> {
  const out: File[] = new Array(files.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, files.length) }, async () => {
      while (next < files.length) {
        const i = next++;
        out[i] = await toBrowserReadable(files[i]);
      }
    }),
  );
  return out;
}
