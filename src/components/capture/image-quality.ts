/**
 * Frame quality from raw pixels: sharpness (variance of the Laplacian, the standard focus and motion-blur
 * measure) and brightness (mean luma). Pure; the camera loop passes a small RGBA crop of the subject.
 */

/** Rec. 601 luma of an RGBA buffer, one byte per pixel. */
export function toGray(rgba: ArrayLike<number>, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) / 1000;
  return out;
}

/** Variance of the 4-neighbour Laplacian. Higher = sharper. A blurred or smeared frame scores low. */
export function laplacianVariance(gray: ArrayLike<number>, w: number, h: number): number {
  if (w < 3 || h < 3) return 0;
  let sum = 0;
  let sq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = gray[i - w] + gray[i + w] + gray[i - 1] + gray[i + 1] - 4 * gray[i];
      sum += v;
      sq += v * v;
      n++;
    }
  }
  const mean = sum / n;
  return sq / n - mean * mean;
}

export function meanLuma(gray: ArrayLike<number>): number {
  if (!gray.length) return 0;
  let s = 0;
  for (let i = 0; i < gray.length; i++) s += gray[i];
  return s / gray.length;
}

/** Both measures from one RGBA crop. */
export function frameQuality(rgba: ArrayLike<number>, w: number, h: number): { sharpness: number; brightness: number } {
  const g = toGray(rgba, w, h);
  return { sharpness: laplacianVariance(g, w, h), brightness: meanLuma(g) };
}
