"use client";
/**
 * Find the face in a still photo, on this device (MediaPipe, served by Atelier itself: the browser never contacts a
 * third party and the photo never leaves it for this). Returns the face's box as fractions of the photo, or null when
 * there is no face, the model can't load, or it takes too long; callers then fall back to the top of the photo.
 */
import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import { loadFaceImageLandmarker } from "@/components/capture/vision";
import type { Box } from "@/lib/portrait/hair-box";

let landmarker: Promise<FaceLandmarker> | null = null;
const TIMEOUT_MS = 20_000;

/** Load an image and wait until it is decoded. Rejects when it can't be read. */
export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("The photo couldn't be loaded."));
    img.src = src;
  });
}

export async function detectFaceBox(img: HTMLImageElement): Promise<Box | null> {
  try {
    const work = (async () => {
      landmarker ??= loadFaceImageLandmarker().catch((e) => {
        landmarker = null; // try again next time
        throw e;
      });
      const result = (await landmarker).detect(img);
      const pts = result.faceLandmarks?.[0];
      if (!pts?.length) return null;
      let minX = 1, minY = 1, maxX = 0, maxY = 0;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      const w = maxX - minX;
      const h = maxY - minY;
      return w > 0.02 && h > 0.02 ? { x: Math.max(0, minX), y: Math.max(0, minY), w, h } : null;
    })();
    return await Promise.race([work, new Promise<null>((r) => setTimeout(() => r(null), TIMEOUT_MS))]);
  } catch {
    return null;
  }
}
