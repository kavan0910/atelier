import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { heicToJpeg, isHeic, readableImage } from "./heic";

/** Minimal ISO-BMFF ftyp box: size, "ftyp", major brand, minor version, compatible brands. */
function ftyp(major: string, compatible: string[] = []): Buffer {
  const size = 16 + compatible.length * 4;
  const b = Buffer.alloc(size + 8);
  b.writeUInt32BE(size, 0);
  b.write("ftyp", 4, "ascii");
  b.write(major, 8, "ascii");
  compatible.forEach((c, i) => b.write(c, 16 + i * 4, "ascii"));
  return b;
}

describe("isHeic", () => {
  it("recognises HEVC-coded HEIF brands", () => {
    for (const brand of ["heic", "heix", "hevc", "heim", "heis"]) expect(isHeic(ftyp(brand))).toBe(true);
    expect(isHeic(ftyp("mif1", ["mif1", "heic"]))).toBe(true);
  });
  it("leaves AVIF, JPEG, PNG and junk to sharp", () => {
    expect(isHeic(ftyp("avif", ["avif", "mif1"]))).toBe(false);
    expect(isHeic(ftyp("mif1", ["mif1", "avif"]))).toBe(false);
    expect(isHeic(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(false);
    expect(isHeic(Buffer.from("\x89PNG\r\n\x1a\n........", "latin1"))).toBe(false);
    expect(isHeic(Buffer.alloc(4))).toBe(false);
  });
  it("passes non-HEIC bytes through readableImage untouched", async () => {
    const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#123456" } }).png().toBuffer();
    expect(await readableImage(png)).toBe(png);
  });
  it("returns undecodable HEIC unchanged so callers report a normal bad-image error", async () => {
    const bogus = ftyp("heic");
    expect(await readableImage(bogus)).toBe(bogus);
  });
});

// Real round trip needs a HEIC encoder; macOS ships one in `sips`. Skipped elsewhere.
const hasSips = process.platform === "darwin" && (() => {
  try {
    execFileSync("sips", ["--help"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!hasSips)("heicToJpeg (real HEIC from sips)", () => {
  it("decodes to an upright JPEG with the right size and colours", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atelier-heic-"));
    try {
      // 120×80: left half red, right half blue — checks dimensions, orientation and colour survive.
      const src = path.join(dir, "in.png");
      const red = await sharp({ create: { width: 60, height: 80, channels: 3, background: "#ff0000" } }).png().toBuffer();
      await sharp({ create: { width: 120, height: 80, channels: 3, background: "#0000ff" } })
        .composite([{ input: red, left: 0, top: 0 }])
        .png()
        .toFile(src);
      const heicPath = path.join(dir, "out.heic");
      execFileSync("sips", ["-s", "format", "heic", src, "--out", heicPath], { stdio: "ignore" });
      const heic = fs.readFileSync(heicPath);
      expect(isHeic(heic)).toBe(true);

      const jpeg = await heicToJpeg(heic);
      const meta = await sharp(jpeg).metadata();
      expect(meta.format).toBe("jpeg");
      expect([meta.width, meta.height]).toEqual([120, 80]);
      expect(meta.exif).toBeUndefined();

      const { data } = await sharp(jpeg).raw().toBuffer({ resolveWithObject: true });
      const px = (x: number, y: number) => Array.from(data.subarray((y * 120 + x) * 3, (y * 120 + x) * 3 + 3));
      const [lr, , lb] = px(15, 40);
      const [rr, , rb] = px(105, 40);
      expect(lr).toBeGreaterThan(200);
      expect(lb).toBeLessThan(60);
      expect(rb).toBeGreaterThan(200);
      expect(rr).toBeLessThan(60);

      // And the upload path converts it so sharp can read it.
      expect((await sharp(await readableImage(heic)).metadata()).format).toBe("jpeg");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
