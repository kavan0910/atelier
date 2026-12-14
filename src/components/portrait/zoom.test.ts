import { describe, expect, it } from "vitest";
import {
  IDENTITY,
  MAX_ZOOM,
  TAP_ZOOM,
  clampView,
  doubleTapView,
  flingView,
  maxZoomFor,
  panBounds,
  pinchView,
  rubberClamp,
  rubberPan,
  rubberScale,
  settleView,
  stepView,
  wheelFactor,
  zoomAbout,
  type View,
} from "./zoom";

const size = { w: 300, h: 400 };
/** Where picture point c (relative to centre) lands on screen. */
const screenOf = (v: View, cx: number, cy: number) => ({ x: v.x + v.s * cx, y: v.y + v.s * cy });

describe("zoom math", () => {
  it("pan bounds grow with scale and are zero at 1x", () => {
    expect(panBounds(1, size)).toEqual({ x: 0, y: 0 });
    expect(panBounds(2, size)).toEqual({ x: 150, y: 200 });
    expect(panBounds(0.8, size)).toEqual({ x: 0, y: 0 });
  });

  it("clamps scale into [1, max] and pan inside the bounds", () => {
    expect(clampView({ s: 6, x: 9999, y: -9999 }, size)).toEqual({ s: MAX_ZOOM, x: 450, y: -600 });
    expect(clampView({ s: 0.5, x: 10, y: 10 }, size)).toEqual({ s: 1, x: 0, y: 0 });
    expect(clampView({ s: 2, x: 20, y: -30 }, size, 3)).toEqual({ s: 2, x: 20, y: -30 });
    expect(clampView({ s: 3.5, x: 0, y: 0 }, size, 2.5).s).toBe(2.5);
  });

  it("rubber band leaves values inside alone and resists progressively outside", () => {
    expect(rubberClamp(5, 0, 10, 100)).toBe(5);
    const a = rubberClamp(20, 0, 10, 100) - 10;
    const b = rubberClamp(110, 0, 10, 100) - 10;
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(10);
    expect(b).toBeGreaterThan(a);
    expect(b / 100).toBeLessThan(a / 10); // the further past, the less it follows
    expect(rubberClamp(-20, 0, 10, 100)).toBeLessThan(0);
    expect(rubberClamp(-20, 0, 10, 100)).toBeGreaterThan(-20);
  });

  it("rubber-bands scale past both limits", () => {
    expect(rubberScale(2, 1, 4)).toBeCloseTo(2);
    const over = rubberScale(8, 1, 4);
    expect(over).toBeGreaterThan(4);
    expect(over).toBeLessThan(8);
    const under = rubberScale(0.5, 1, 4);
    expect(under).toBeLessThan(1);
    expect(under).toBeGreaterThan(0.5);
  });

  it("zooming about a focal point keeps the picture point under it fixed", () => {
    const v0: View = { s: 1.5, x: 20, y: -10 };
    const f = { x: 60, y: -80 };
    const c = { x: (f.x - v0.x) / v0.s, y: (f.y - v0.y) / v0.s };
    const v1 = zoomAbout(v0, 3, f.x, f.y);
    expect(v1.s).toBe(3);
    const p = screenOf(v1, c.x, c.y);
    expect(p.x).toBeCloseTo(f.x);
    expect(p.y).toBeCloseTo(f.y);
  });

  it("zoom about the centre from identity does not pan", () => {
    expect(zoomAbout(IDENTITY, 2, 0, 0)).toEqual({ s: 2, x: 0, y: 0 });
  });

  it("settles an over-pinch back to the cap around the focal point, and an under-pinch to identity", () => {
    const over = settleView({ s: 5, x: 0, y: 0 }, size, 4, 0, 0);
    expect(over).toEqual({ s: 4, x: 0, y: 0 });
    expect(settleView({ s: 0.7, x: 30, y: 30 }, size, 4)).toEqual(IDENTITY);
    const panned = settleView({ s: 2, x: 400, y: 0 }, size, 4);
    expect(panned.x).toBe(150);
  });

  it("projects a pan flick and keeps the result inside the bounds", () => {
    const v = flingView({ s: 2, x: 0, y: 0 }, 200, 0, size, 4);
    expect(v.x).toBeGreaterThan(50);
    expect(v.x).toBeLessThanOrEqual(150);
    expect(flingView({ s: 2, x: 0, y: 0 }, 99999, -99999, size, 4)).toEqual({ s: 2, x: 150, y: -200 });
  });

  it("double tap zooms to 2.5x at the point, and back out when zoomed", () => {
    const v = doubleTapView(IDENTITY, 40, -60, size, 4);
    expect(v.s).toBe(TAP_ZOOM);
    // the tapped picture point stays under the finger (inside bounds here)
    const p = screenOf(v, 40, -60);
    expect(p.x).toBeCloseTo(40);
    expect(p.y).toBeCloseTo(-60);
    expect(doubleTapView(v, 0, 0, size, 4)).toEqual(IDENTITY);
    // capped renders: double tap goes only as deep as the cap
    expect(doubleTapView(IDENTITY, 0, 0, size, 2).s).toBe(2);
    // a tap at the very edge is clamped so no gap shows
    const edge = doubleTapView(IDENTITY, 150, 200, size, 4);
    expect(Math.abs(edge.x)).toBeLessThanOrEqual(panBounds(edge.s, size).x);
  });

  it("steps zoom up to the cap and back to exactly 1x", () => {
    let v: View = IDENTITY;
    v = stepView(v, 1, size, 4);
    expect(v.s).toBeCloseTo(1.6);
    v = stepView(v, 1, size, 4);
    v = stepView(v, 1, size, 4);
    expect(v.s).toBe(4);
    v = stepView(v, 1, size, 4);
    expect(v.s).toBe(4);
    for (let i = 0; i < 4; i++) v = stepView(v, -1, size, 4);
    expect(v).toEqual(IDENTITY);
  });

  it("wheel zooms in on negative delta, out on positive, gently", () => {
    expect(wheelFactor(-100, 0, false)).toBeGreaterThan(1);
    expect(wheelFactor(100, 0, false)).toBeLessThan(1);
    expect(wheelFactor(-10, 0, true)).toBeGreaterThan(wheelFactor(-10, 0, false));
    expect(wheelFactor(-100000, 0, false)).toBeLessThan(1.5); // clamped per event
  });

  it("caps zoom by render resolution, never below the double-tap zoom", () => {
    expect(maxZoomFor(896, 300, false)).toBe(MAX_ZOOM);
    expect(maxZoomFor(896, 600, false)).toBe(TAP_ZOOM);
    expect(maxZoomFor(896, 450, false)).toBeCloseTo(3.19, 2);
    expect(maxZoomFor(896, 9000, true)).toBe(MAX_ZOOM);
    expect(maxZoomFor(0, 300, false)).toBe(MAX_ZOOM);
  });

  it("pinch: spread scales, the picture point under the midpoint follows the midpoint", () => {
    const m0 = { x: 10, y: 20, d: 100 };
    const m = { x: 30, y: 0, d: 200 };
    const v = pinchView(IDENTITY, m0, m, size, 4);
    expect(v.s).toBeCloseTo(2);
    const p = screenOf(v, 10, 20);
    expect(p.x).toBeCloseTo(30);
    expect(p.y).toBeCloseTo(0);
    // past the cap it rubber-bands instead of stopping dead
    const far = pinchView(IDENTITY, { x: 0, y: 0, d: 50 }, { x: 0, y: 0, d: 400 }, size, 4);
    expect(far.s).toBeGreaterThan(4);
    expect(far.s).toBeLessThan(8);
  });

  it("rubber pan resists past the bounds", () => {
    const v = rubberPan({ s: 2, x: 250, y: 0 }, size);
    expect(v.x).toBeGreaterThan(150);
    expect(v.x).toBeLessThan(250);
  });
});
