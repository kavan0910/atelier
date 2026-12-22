/**
 * The geometry of "zoom in to my face and hair". Pure, so the browser (finding the box, animating the zoom) and the
 * server (checking it, cropping with sharp) share it and it can be tested. A box is {x, y, w, h}, each 0..1 of the
 * photo's width and height.
 */
export type Box = { x: number; y: number; w: number; h: number };

/** The shape of the head-and-hair crop sent to the model: width / height (4:5, a portrait). */
export const HAIR_ASPECT = 0.8;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Grow a face box (from the landmarks) into a box that holds the whole head of hair: about 0.75 of the face's
 * height above it, about 0.45 of its width to each side and a little below the chin, then widened or heightened to
 * `aspect` and kept inside the photo. `imgW`/`imgH` are the photo's pixels (a box in fractions has a different
 * shape in pixels).
 */
export function growFaceBox(face: Box, imgW: number, imgH: number, aspect = HAIR_ASPECT): Box {
  const fw = face.w * imgW;
  const fh = face.h * imgH;
  const top = face.y * imgH - 0.75 * fh;
  const bottom = face.y * imgH + fh + 0.35 * fh;
  const cx = (face.x + face.w / 2) * imgW;
  const cy = (top + bottom) / 2;
  let h = Math.max(bottom - top, (fw * 1.9) / aspect);
  let w = h * aspect;
  // Never bigger than the photo.
  if (w > imgW) {
    w = imgW;
    h = w / aspect;
  }
  if (h > imgH) {
    h = imgH;
    w = h * aspect;
  }
  const x = clamp(cx - w / 2, 0, imgW - w);
  const y = clamp(cy - h / 2, 0, imgH - h);
  return { x: x / imgW, y: y / imgH, w: w / imgW, h: h / imgH };
}

/** No face found: the top of the photo, at the crop's shape (a head sits near the top of a standing photo). */
export function fallbackBox(imgW: number, imgH: number, aspect = HAIR_ASPECT): Box {
  let w = imgW;
  let h = w / aspect;
  if (h > imgH) {
    h = imgH;
    w = h * aspect;
  }
  return { x: (imgW - w) / 2 / imgW, y: 0, w: w / imgW, h: h / imgH };
}

/**
 * A box from the outside world, checked and rounded to 0.01 so detector jitter makes the same crop (and so the same
 * cache entry). Null when it isn't a usable box: not numbers, outside the photo, or tiny.
 */
export function normaliseBox(v: unknown): Box | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const [x, y, w, h] = [r.x, r.y, r.w, r.h].map((n) => (typeof n === "number" && Number.isFinite(n) ? round2(n) : NaN));
  if ([x, y, w, h].some(Number.isNaN)) return null;
  if (x < 0 || y < 0 || w < 0.1 || h < 0.1 || x + w > 1.0001 || y + h > 1.0001) return null;
  return { x, y, w, h };
}

/**
 * How to show a photo inside a frame so that `box` fills the frame (the zoom). The photo is laid out to fit the frame
 * ("contain", centred), then scaled and moved: at `t` = 0 you see the whole photo, at `t` = 1 the box fills the
 * frame. All in the frame's own pixels; apply as `translate(tx px, ty px) scale(s)` with `transform-origin: 0 0` on
 * an element sized `baseW` x `baseH`.
 */
export function zoomFrame(frameW: number, frameH: number, imgW: number, imgH: number, box: Box, t: number) {
  const scaleToFit = Math.min(frameW / imgW, frameH / imgH);
  const baseW = imgW * scaleToFit;
  const baseH = imgH * scaleToFit;
  const s0 = 1;
  const tx0 = (frameW - baseW) / 2;
  const ty0 = (frameH - baseH) / 2;
  // Final: the box (in base pixels) scaled to cover the frame.
  const s1 = Math.max(frameW / (box.w * baseW), frameH / (box.h * baseH));
  const tx1 = (frameW - box.w * baseW * s1) / 2 - box.x * baseW * s1;
  const ty1 = (frameH - box.h * baseH * s1) / 2 - box.y * baseH * s1;
  const k = clamp(t, 0, 1);
  // Interpolate the scale geometrically so the zoom feels even.
  const s = s0 * Math.pow(s1 / s0, k);
  const lerp = (a: number, b: number) => a + (b - a) * k;
  return { baseW, baseH, s, tx: lerp(tx0, tx1), ty: lerp(ty0, ty1) };
}
