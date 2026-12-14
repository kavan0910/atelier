import { describe, expect, it } from "vitest";
import { GREEN_KEY, MAGENTA_KEY, chooseKey, cleanAlpha, greenShare, matteFromChromaKey, type Rgb } from "./matte";

const W = 120, H = 160;
/** A render: key background, an optional darker key shadow under the garment, and a tee-shaped garment painted by `paint`. */
function render(bg: Rgb, paint: (x: number, y: number) => Rgb | null, shadow = false): Buffer {
  const px = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      let c: Rgb = bg;
      if (shadow && y > 130 && y < 145 && x > 25 && x < 95) c = [Math.round(bg[0] * 0.55), Math.round(bg[1] * 0.55), Math.round(bg[2] * 0.55)];
      const g = tee(x, y) ? paint(x, y) : null;
      if (g) c = g;
      px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255;
    }
  }
  return px;
}
// Body 35..85 × 30..130, sleeves 15..105 × 30..60.
const tee = (x: number, y: number) => (x >= 35 && x < 85 && y >= 30 && y < 130) || (x >= 15 && x < 105 && y >= 30 && y < 60);
const opaqueShare = (px: Buffer, pred: (x: number, y: number) => boolean) => {
  let a = 0, n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (pred(x, y)) { n++; if (px[(y * W + x) * 4 + 3] >= 128) a++; }
  return a / n;
};
const outside = (x: number, y: number) => !tee(x, y) && !(x >= 13 && x < 107 && y >= 28 && y < 132);
const inside = (x: number, y: number) => x >= 37 && x < 83 && y >= 32 && y < 128;

describe("chroma-key matte (white and partly white garments)", () => {
  it("keeps an all-white tee whole and removes the green background and its shadow", () => {
    const px = render(GREEN_KEY.rgb, () => [250, 250, 250], true);
    expect(matteFromChromaKey(px, W, H, GREEN_KEY)).not.toBeNull();
    expect(opaqueShare(px, inside)).toBe(1);
    expect(opaqueShare(px, outside)).toBe(0);
    expect(cleanAlpha(px, W, H)).toMatchObject({ left: 15, top: 30, width: 90, height: 100 });
  });

  it("keeps a half-white, half-black tee whole", () => {
    const px = render(GREEN_KEY.rgb, (x) => (x < 60 ? [255, 255, 255] : [12, 12, 12]));
    matteFromChromaKey(px, W, H, GREEN_KEY);
    expect(opaqueShare(px, inside)).toBe(1);
    expect(opaqueShare(px, outside)).toBe(0);
  });

  it("keeps a light-grey tee with a white print", () => {
    const px = render(GREEN_KEY.rgb, (x, y) => (x > 50 && x < 70 && y > 60 && y < 80 ? [255, 255, 255] : [205, 205, 200]));
    matteFromChromaKey(px, W, H, GREEN_KEY);
    expect(opaqueShare(px, inside)).toBe(1);
  });

  it("removes green spill from the garment's edge", () => {
    const px = render(GREEN_KEY.rgb, (x) => (x === 35 || x === 84 ? [200, 235, 200] : [250, 250, 250]));
    matteFromChromaKey(px, W, H, GREEN_KEY);
    const i = (80 * W + 35) * 4;
    expect(px[i + 1]).toBeLessThanOrEqual(Math.max(px[i], px[i + 2]));
  });

  it("uses magenta for a green garment and keeps it", () => {
    expect(chooseKey(0.5).key).toBe("magenta");
    expect(chooseKey(0.02).key).toBe("green");
    const px = render(MAGENTA_KEY.rgb, () => [40, 160, 70], true);
    expect(matteFromChromaKey(px, W, H, MAGENTA_KEY)).not.toBeNull();
    expect(opaqueShare(px, inside)).toBe(1);
    expect(opaqueShare(px, outside)).toBe(0);
  });

  it("returns null when the render ignored the key colour (white background), so the caller falls back", () => {
    const px = render([255, 255, 255], () => [20, 20, 20]);
    expect(matteFromChromaKey(px, W, H, GREEN_KEY)).toBeNull();
  });

  it("measures how green a photo is", () => {
    const green = Buffer.from(Array.from({ length: 30 }, () => [30, 150, 60]).flat());
    const white = Buffer.from(Array.from({ length: 30 }, () => [240, 240, 240]).flat());
    expect(greenShare(green, 3)).toBe(1);
    expect(greenShare(white, 3)).toBe(0);
  });
});
