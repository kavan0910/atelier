"use client";
/**
 * Browser-side image helpers. Background removal uses @imgly/background-removal (WASM/ONNX, runs on-device),
 * imported lazily because it is heavy. Runs are serialised so bulk uploads don't exhaust memory.
 */
type Imgly = typeof import("@imgly/background-removal");
let imgly: Promise<Imgly> | null = null;
let queue: Promise<unknown> = Promise.resolve();

// The toggle now means "clean up photos" (AI first, on-device fallback); a new key so an old "off" for the
// on-device remover doesn't silently turn the clean-up off.
export const BG_PREF_KEY = "atelier.cleanupPhotos";

export function bgRemovalEnabled(): boolean {
  try {
    return localStorage.getItem(BG_PREF_KEY) !== "off";
  } catch {
    return true;
  }
}
export function setBgRemovalEnabled(on: boolean) {
  try {
    localStorage.setItem(BG_PREF_KEY, on ? "on" : "off");
  } catch {
    /* storage unavailable — preference just won't persist */
  }
}

/** Returns a transparent PNG cutout, or null if removal fails (callers keep the original). */
export function removeBackgroundSafe(src: Blob | string, onProgress?: (fraction: number) => void): Promise<Blob | null> {
  const run = async () => {
    try {
      imgly ??= import("@imgly/background-removal");
      const { removeBackground } = await imgly;
      // The library resolves relative URLs against its own CDN (staticimgly.com), so /api/files/… 404ed and
      // product-link / matched-product photos never got a cutout. Hand it an absolute URL.
      const input = typeof src === "string" ? new URL(src, window.location.href).href : src;
      return await removeBackground(input, {
        output: { format: "image/png" },
        progress: (key, current, total) => {
          if (onProgress && total > 0 && key.startsWith("fetch")) onProgress(Math.min(1, current / total));
        },
      });
    } catch (e) {
      console.warn("[atelier] background removal failed; keeping original", e);
      imgly = null; // allow a retry on the next image
      return null;
    }
  };
  const p = queue.then(run, run);
  queue = p.catch(() => undefined);
  return p;
}

/**
 * Decode upright. An <img> element applies the photo's EXIF orientation in every current browser (and drawImage /
 * naturalWidth follow it); createImageBitmap's `imageOrientation` is not honoured everywhere (older Safari), which
 * left phone photos sideways. createImageBitmap is only the fallback.
 */
async function decodeUpright(file: Blob): Promise<{ src: CanvasImageSource; w: number; h: number; done: () => void }> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new Error("no size");
    return { src: img, w: img.naturalWidth, h: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { src: bmp, w: bmp.width, h: bmp.height, done: () => bmp.close() };
  }
}

/** Downscale (applying EXIF orientation) to ≤ maxEdge and re-encode as JPEG to keep uploads small. */
export async function downscale(file: Blob, maxEdge = 2000): Promise<Blob> {
  try {
    const img = await decodeUpright(file);
    const scale = Math.min(1, maxEdge / Math.max(img.w, img.h));
    // Small JPEGs go as they are: the server applies their EXIF orientation itself.
    if (scale === 1 && file.size < 4 * 1024 * 1024 && file.type === "image/jpeg") {
      img.done();
      return file;
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.w * scale);
    canvas.height = Math.round(img.h * scale);
    canvas.getContext("2d")!.drawImage(img.src, 0, 0, canvas.width, canvas.height);
    img.done();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.9));
    return blob ?? file;
  } catch {
    return file; // unsupported format in this browser — let the server try
  }
}

/** Run async tasks with a concurrency limit. */
export async function runPool<T>(items: T[], limit: number, worker: (item: T, index: number) => Promise<void>): Promise<void> {
  let next = 0;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      await worker(items[i], i);
    }
  });
  await Promise.all(lanes);
}
