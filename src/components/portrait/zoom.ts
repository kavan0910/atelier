/**
 * Pure zoom and pan math for the portrait. A view is `translate(x, y) scale(s)` applied with the transform origin at
 * the centre of the mirror, so (x, y) is how far the centre of the picture has moved, in CSS px, and a point `c` in
 * the unscaled picture (relative to the centre) lands on screen at `t + s * c`.
 */
import { project, rubberband } from "@/components/room/spring";

export type View = { s: number; x: number; y: number };
export type Size = { w: number; h: number };

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
/** Double tap zooms here (or to the cap, if the render can't hold 2.5x). */
export const TAP_ZOOM = 2.5;
/** Each press of + or − multiplies or divides by this. */
export const ZOOM_STEP = 1.6;
/** Below this the portrait counts as not zoomed: a drag turns instead of pans. */
export const ZOOMED = 1.01;
/** Rubber band past the zoom limits works in log space; this is the "dimension" of that band. */
const SCALE_BAND = 0.9;

export const IDENTITY: View = { s: 1, x: 0, y: 0 };

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** How far the centre may move at scale `s` before the picture's edge leaves the mirror's edge. */
export function panBounds(s: number, size: Size): { x: number; y: number } {
  const k = Math.max(0, s - 1) / 2;
  return { x: k * size.w, y: k * size.h };
}

/** Past [lo, hi] the value follows with progressive resistance (Apple's rubber band), inside it is untouched. */
export function rubberClamp(v: number, lo: number, hi: number, dim: number): number {
  if (v < lo) return lo - rubberband(lo - v, dim);
  if (v > hi) return hi + rubberband(v - hi, dim);
  return v;
}

/** Scale with resistance past [min, max]. Works on log(scale) so pinching out and in feel the same. */
export function rubberScale(s: number, min: number, max: number): number {
  return Math.exp(rubberClamp(Math.log(Math.max(1e-3, s)), Math.log(min), Math.log(max), SCALE_BAND));
}

/**
 * Zoom to `s2` keeping the picture point under the focal point `(fx, fy)` where it is. Focal coordinates are
 * relative to the mirror's centre, in CSS px.
 */
export function zoomAbout(v: View, s2: number, fx: number, fy: number): View {
  const k = s2 / v.s;
  return { s: s2, x: fx - (fx - v.x) * k, y: fy - (fy - v.y) * k };
}

/** The nearest view that is fully inside the limits: scale in [1, max], no gap between picture and mirror edge. */
export function clampView(v: View, size: Size, max = MAX_ZOOM): View {
  const s = clamp(v.s, MIN_ZOOM, max);
  const b = panBounds(s, size);
  return { s, x: clamp(v.x, -b.x, b.x), y: clamp(v.y, -b.y, b.y) };
}

/** The pan as it tracks a finger: free inside the bounds, rubber-banded past them. */
export function rubberPan(v: View, size: Size): View {
  const b = panBounds(v.s, size);
  return { s: v.s, x: rubberClamp(v.x, -b.x, b.x, size.w), y: rubberClamp(v.y, -b.y, b.y, size.h) };
}

/**
 * Where a pinch (or a wheel zoom) comes to rest: the scale springs back inside the limits around the last focal
 * point, then the pan is clamped. Without overshoot this is the view itself.
 */
export function settleView(v: View, size: Size, max: number, fx = 0, fy = 0): View {
  const s = clamp(v.s, MIN_ZOOM, max);
  const z = s === v.s ? v : zoomAbout(v, s, fx, fy);
  const out = clampView(z, size, max);
  return out.s <= MIN_ZOOM + 1e-6 ? IDENTITY : out;
}

/** Where a pan flick comes to rest: the release velocity (px/s) projected with Apple's deceleration, clamped. */
export function flingView(v: View, vx: number, vy: number, size: Size, max: number): View {
  return clampView({ s: v.s, x: v.x + project(vx), y: v.y + project(vy) }, size, max);
}

/** Double tap: zoomed out, zoom in at that point; zoomed in, back to the whole picture. */
export function doubleTapView(v: View, fx: number, fy: number, size: Size, max: number): View {
  if (v.s > ZOOMED) return IDENTITY;
  return clampView(zoomAbout(v, Math.min(TAP_ZOOM, max), fx, fy), size, max);
}

/** One press of + (dir 1) or − (dir −1), about the centre of what's on screen. Snaps to 1x and to the cap. */
export function stepView(v: View, dir: 1 | -1, size: Size, max: number): View {
  let s2 = dir > 0 ? v.s * ZOOM_STEP : v.s / ZOOM_STEP;
  if (s2 < 1.15) s2 = 1;
  if (s2 > max * 0.94) s2 = max;
  return settleView(zoomAbout(v, s2, 0, 0), size, max);
}

/** Wheel and trackpad-pinch zoom factor for one wheel event. ctrlKey (a trackpad pinch) sends small deltas. */
export function wheelFactor(deltaY: number, deltaMode: number, pinch: boolean): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  return Math.exp(-clamp(px, -120, 120) * (pinch ? 0.01 : 0.002));
}

/**
 * The deepest zoom the picture holds up to. A vector frame holds any zoom. A raster frame is allowed until one
 * of its pixels would cover ~1.6 CSS px (soft enough to still read as a photo), never less than the double-tap
 * zoom and never more than 4x. Renders are 1K today (896 x 1195 for 3:4), so a 300 px mirror gets 4x and a
 * full-screen mirror ~600 px wide gets 2.5x.
 */
export function maxZoomFor(naturalWidth: number, displayWidth: number, vector: boolean): number {
  if (vector || !naturalWidth || !displayWidth) return MAX_ZOOM;
  return clamp((naturalWidth * 1.6) / displayWidth, TAP_ZOOM, MAX_ZOOM);
}

/** Two pointers: their midpoint and distance. */
export function pinchOf(a: { x: number; y: number }, b: { x: number; y: number }) {
  return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
}

/**
 * A pinch in progress: the picture point that was under the starting midpoint follows the current midpoint, and
 * the scale follows the finger spread (rubber-banded past the limits).
 */
export function pinchView(start: View, m0: { x: number; y: number; d: number }, m: { x: number; y: number; d: number }, size: Size, max: number): View {
  const s = rubberScale(start.s * (m.d / Math.max(1, m0.d)), MIN_ZOOM, max);
  const k = s / start.s;
  const v = { s, x: m.x - (m0.x - start.x) * k, y: m.y - (m0.y - start.y) * k };
  return rubberPan(v, size);
}
