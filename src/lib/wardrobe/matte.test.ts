import { describe, expect, it } from "vitest";
import { cleanAlpha, contrastBackground, matteFromPlainBackground, padBox } from "./matte";

/** w×h RGBA filled with `bg`, with filled rects painted on top. */
function canvas(w: number, h: number, bg: [number, number, number], rects: { x: number; y: number; w: number; h: number; rgb: [number, number, number]; a?: number }[] = []) {
  const px = Buffer.alloc(w * h * 4);
  for (let p = 0; p < w * h; p++) px.set([...bg, 255], p * 4);
  for (const r of rects) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) px.set([...r.rgb, r.a ?? 255], (y * w + x) * 4);
  return px;
}
const alpha = (px: Buffer, w: number, x: number, y: number) => px[(y * w + x) * 4 + 3];

describe("matteFromPlainBackground", () => {
  it("clears the border-connected background and keeps the garment opaque", () => {
    const px = canvas(40, 40, [255, 255, 255], [{ x: 10, y: 10, w: 20, h: 20, rgb: [30, 90, 70] }]);
    matteFromPlainBackground(px, 40, 40, [255, 255, 255]);
    expect(alpha(px, 40, 2, 2)).toBe(0);
    expect(alpha(px, 40, 20, 20)).toBe(255);
  });
  it("keeps background-coloured areas inside the garment (a white button)", () => {
    const px = canvas(40, 40, [255, 255, 255], [{ x: 10, y: 10, w: 20, h: 20, rgb: [30, 90, 70] }, { x: 19, y: 19, w: 3, h: 3, rgb: [255, 255, 255] }]);
    matteFromPlainBackground(px, 40, 40, [255, 255, 255]);
    expect(alpha(px, 40, 20, 20)).toBe(255);
  });
  it("gives near-background edge pixels partial alpha and un-mixes the background colour", () => {
    // Edge pixel = 50% garment (0,0,0) + 50% white → (128,128,128)? too far; use a light anti-aliased pixel instead.
    const px = canvas(10, 10, [255, 255, 255], [{ x: 4, y: 4, w: 2, h: 2, rgb: [30, 30, 30] }, { x: 3, y: 4, w: 1, h: 1, rgb: [230, 230, 230] }]);
    matteFromPlainBackground(px, 10, 10, [255, 255, 255]);
    const a = alpha(px, 10, 3, 4);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(255);
    expect(px[(4 * 10 + 3) * 4]).toBeLessThan(230); // white removed from the colour
  });
  it("works on a dark background for light garments", () => {
    const px = canvas(30, 30, [26, 26, 26], [{ x: 8, y: 8, w: 14, h: 14, rgb: [245, 245, 240] }]);
    matteFromPlainBackground(px, 30, 30, [26, 26, 26]);
    expect(alpha(px, 30, 1, 1)).toBe(0);
    expect(alpha(px, 30, 15, 15)).toBe(255);
  });
});

describe("cleanAlpha", () => {
  it("drops small stray fragments, keeps the garment and returns its bounds", () => {
    const px = canvas(60, 60, [0, 0, 0], [], );
    for (let p = 0; p < 3600; p++) px[p * 4 + 3] = 0; // fully transparent canvas
    const paint = (x: number, y: number, w: number, h: number) => {
      for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) px[(yy * 60 + xx) * 4 + 3] = 255;
    };
    paint(15, 10, 30, 40); // garment
    paint(2, 2, 3, 3); // hanger scrap
    paint(55, 50, 2, 6); // bed-sheet scrap
    const box = cleanAlpha(px, 60, 60);
    expect(alpha(px, 60, 3, 3)).toBe(0);
    expect(alpha(px, 60, 55, 52)).toBe(0);
    expect(alpha(px, 60, 30, 30)).toBe(255);
    expect(box).toEqual({ left: 15, top: 10, width: 30, height: 40 });
  });
  it("keeps a second piece of similar size (a pair of shoes)", () => {
    const px = Buffer.alloc(60 * 30 * 4);
    const paint = (x: number, y: number, w: number, h: number) => {
      for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) px[(yy * 60 + xx) * 4 + 3] = 255;
    };
    paint(5, 5, 20, 20);
    paint(35, 5, 18, 20);
    cleanAlpha(px, 60, 30);
    expect(alpha(px, 60, 10, 10)).toBe(255);
    expect(alpha(px, 60, 40, 10)).toBe(255);
  });
  it("fills pinholes inside the garment but not openings that reach the edge", () => {
    const px = Buffer.alloc(50 * 50 * 4);
    for (let y = 5; y < 45; y++) for (let x = 5; x < 45; x++) px[(y * 50 + x) * 4 + 3] = 255;
    px[(25 * 50 + 25) * 4 + 3] = 0; // 1px pinhole
    cleanAlpha(px, 50, 50);
    expect(alpha(px, 50, 25, 25)).toBe(255);
    expect(alpha(px, 50, 1, 1)).toBe(0);
  });
  it("returns null for an empty cutout", () => {
    expect(cleanAlpha(Buffer.alloc(10 * 10 * 4), 10, 10)).toBeNull();
  });
});

describe("helpers", () => {
  it("padBox grows and clamps", () => {
    expect(padBox({ left: 0, top: 10, width: 50, height: 100 }, 60, 120, 0.1)).toEqual({ left: 0, top: 0, width: 60, height: 120 });
  });
  it("contrastBackground picks charcoal only for very light, unsaturated garments", () => {
    expect(contrastBackground(230, 0.05).css).toBe("#1A1A1A");
    expect(contrastBackground(120, 0.3).css).toBe("#FFFFFF");
    expect(contrastBackground(220, 0.5).css).toBe("#FFFFFF"); // light but colourful: white still contrasts
  });
});
