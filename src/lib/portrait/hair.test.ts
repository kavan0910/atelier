import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import * as schema from "../db/schema";
import { makeTestDb } from "../tryon/test-db";

const ai = vi.hoisted(() => {
  class AiUnavailableError extends Error {}
  class AiResponseError extends Error {
    constructor(m: string, readonly provider: string, readonly reason = "invalid") {
      super(m);
    }
  }
  class AiRequestError extends Error {
    constructor(m: string, readonly provider: string, readonly kind: string) {
      super(m);
    }
  }
  return { AiUnavailableError, AiResponseError, AiRequestError, generateTryOn: vi.fn(), generatePortrait: vi.fn(), portraitAvailable: vi.fn(() => true), resolveImageProvider: vi.fn((): string | null => "gemini") };
});
vi.mock("@/lib/ai/provider", () => ai);

import { HAIRSTYLES, HAIRSTYLE_IDS, hairDepartmentOf, hairStyleById, stylesFor } from "./hairstyles";
import { HAIR_NOTE, HAIR_PROMPT_VERSION, hairItemKey, hairKey, hairPrompt } from "./hair";
import { HAIR_ASPECT, fallbackBox, growFaceBox, normaliseBox, zoomFrame } from "./hair-box";
import { cropToBox, putHairPhoto, putHairSource, readHairPhoto, readHairSource, removeHairPhoto, removeHairSource } from "./hair-source";
import { forgetHairRenders, hairStatus, renderHair, type HairDeps, type HairSourcePath } from "./hair-service";
import { inFlight } from "../tryon/service";

type Parts = { type: string; text?: string; data?: string }[];
const textOf = (call: number) => (ai.generatePortrait.mock.calls[call][0].parts as Parts)[0].text!;
const imagesOf = (call: number) => (ai.generatePortrait.mock.calls[call][0].parts as Parts).filter((p) => p.type === "image").map((p) => Buffer.from(p.data!, "base64").toString());

describe("hairstyle catalog", () => {
  it("has unique ids, readable labels and text for every style", () => {
    expect(new Set(HAIRSTYLE_IDS).size).toBe(HAIRSTYLES.length);
    for (const s of HAIRSTYLES) {
      expect(s.id).toMatch(/^[a-z]+(-[a-z]+)*$/);
      expect(s.label.length).toBeGreaterThan(2);
      expect(s.text.length).toBeGreaterThan(20);
    }
    expect(hairStyleById("quiff")?.label).toBe("Quiff");
    expect(hairStyleById("nope")).toBeUndefined();
  });
  it("lists men's styles, women's styles, or all, following the body frame", () => {
    expect(hairDepartmentOf("masculine")).toBe("men");
    expect(hairDepartmentOf("feminine")).toBe("women");
    expect(hairDepartmentOf("neutral")).toBe("all");
    expect(stylesFor("men").every((s) => s.group === "men")).toBe(true);
    expect(stylesFor("women").every((s) => s.group === "women")).toBe(true);
    expect(stylesFor("all")).toHaveLength(HAIRSTYLES.length);
    expect(stylesFor("men").length).toBeGreaterThanOrEqual(10);
    expect(stylesFor("women").length).toBeGreaterThanOrEqual(8);
  });
});

describe("hair prompt and key", () => {
  it("changes only the hair and keeps the face, beard, colour, texture and hairline", () => {
    const t = hairPrompt(hairStyleById("french-crop")!);
    expect(t).toMatch(/hair is styled as french crop: a French crop/);
    expect(t).toMatch(/Change only the hair on the head/);
    expect(t).toMatch(/face and every facial feature, eyebrows, any beard or stubble, ears, skin tone/);
    expect(t).toMatch(/expression, head angle and pose, clothing, the background, the lighting, the framing and the crop/);
    expect(t).toMatch(/natural hair colour \(including any grey\) and their natural hair texture and density/);
    expect(t).toMatch(/real hairline/);
    expect(t).toMatch(/not a wig/);
    expect(t).toMatch(/never an exaggerated one/);
  });
  it("is not the portrait or best-shape prompt", () => {
    const t = hairPrompt(hairStyleById("quiff")!);
    expect(t).not.toMatch(/Preserve the person's identity exactly/);
    expect(t).not.toMatch(/body composition/);
  });
  it("keys follow every input and are prefixed", () => {
    const base = { sourceHash: "a", styleId: "quiff", model: "m", size: "1K" };
    const k = hairKey(base);
    expect(k.startsWith("hair:")).toBe(true);
    expect(hairKey({ ...base })).toBe(k);
    for (const change of [{ sourceHash: "b" }, { styleId: "bob" }, { model: "n" }, { size: "2K" }]) expect(hairKey({ ...base, ...change })).not.toBe(k);
    expect(hairItemKey("quiff")).toBe("hair:quiff");
    expect(HAIR_PROMPT_VERSION).toBeGreaterThan(0);
    expect(HAIR_NOTE).toMatch(/illustration/);
  });
});

describe("hair crop geometry", () => {
  const within = (b: { x: number; y: number; w: number; h: number }) => b.x >= 0 && b.y >= 0 && b.x + b.w <= 1.0001 && b.y + b.h <= 1.0001;

  it("grows a face box to hold the hair above it, at the crop's shape, inside the photo", () => {
    // A selfie 3000x4000 with the face in the upper middle.
    const face = { x: 0.35, y: 0.25, w: 0.3, h: 0.22 };
    const b = growFaceBox(face, 3000, 4000);
    expect(within(b)).toBe(true);
    expect((b.w * 3000) / (b.h * 4000)).toBeCloseTo(HAIR_ASPECT, 2);
    expect(b.y).toBeLessThan(face.y - 0.1); // room above the face for the hair
    expect(b.x).toBeLessThan(face.x);
    expect(b.x + b.w).toBeGreaterThan(face.x + face.w);
    expect(b.y + b.h).toBeGreaterThan(face.y + face.h); // chin and a little neck
  });
  it("keeps a face near the photo's edge inside the photo (shifts, never leaves)", () => {
    for (const face of [{ x: 0.0, y: 0.0, w: 0.3, h: 0.2 }, { x: 0.7, y: 0.78, w: 0.3, h: 0.22 }, { x: 0.3, y: 0.0, w: 0.5, h: 0.4 }]) {
      const b = growFaceBox(face, 2000, 3000);
      expect(within(b)).toBe(true);
      expect((b.w * 2000) / (b.h * 3000)).toBeCloseTo(HAIR_ASPECT, 2);
    }
  });
  it("copes with a face that fills the photo", () => {
    const b = growFaceBox({ x: 0.05, y: 0.05, w: 0.9, h: 0.9 }, 1000, 1000);
    expect(within(b)).toBe(true);
    expect(b.w).toBeLessThanOrEqual(1);
  });
  it("falls back to the top of the photo when no face is found", () => {
    const tall = fallbackBox(1000, 3000);
    expect(tall.y).toBe(0);
    expect((tall.w * 1000) / (tall.h * 3000)).toBeCloseTo(HAIR_ASPECT, 2);
    const wide = fallbackBox(4000, 2000);
    expect(wide.y).toBe(0);
    expect(wide.h).toBe(1);
    expect(within(wide)).toBe(true);
  });
  it("checks and rounds boxes from outside, so detector jitter makes the same crop", () => {
    expect(normaliseBox({ x: 0.2049, y: 0.101, w: 0.5, h: 0.62 })).toEqual({ x: 0.2, y: 0.1, w: 0.5, h: 0.62 });
    expect(normaliseBox({ x: 0.2051, y: 0.1, w: 0.5, h: 0.62 })).toEqual({ x: 0.21, y: 0.1, w: 0.5, h: 0.62 });
    for (const bad of [null, "x", { x: "0.1" }, { x: -0.1, y: 0, w: 0.5, h: 0.5 }, { x: 0.6, y: 0, w: 0.6, h: 0.5 }, { x: 0, y: 0, w: 0.05, h: 0.5 }, { x: NaN, y: 0, w: 0.5, h: 0.5 }, { x: 0, y: 0.7, w: 0.5, h: 0.5 }]) {
      expect(normaliseBox(bad)).toBeNull();
    }
  });
  it("zooms from the whole photo to the box filling the frame", () => {
    const box = { x: 0.3, y: 0.1, w: 0.4, h: 0.3 };
    const start = zoomFrame(400, 500, 3000, 4000, box, 0);
    expect(start.s).toBe(1);
    expect(start.baseH).toBeCloseTo(500, 5); // a tall photo fits the frame's height
    expect(start.tx).toBeCloseTo((400 - start.baseW) / 2, 5);
    const end = zoomFrame(400, 500, 3000, 4000, box, 1);
    // The box covers the frame and its centre lands on the frame's centre.
    const bw = box.w * end.baseW * end.s;
    const bh = box.h * end.baseH * end.s;
    expect(bw).toBeGreaterThanOrEqual(399.5);
    expect(bh).toBeGreaterThanOrEqual(499.5);
    expect(end.tx + (box.x + box.w / 2) * end.baseW * end.s).toBeCloseTo(200, 3);
    expect(end.ty + (box.y + box.h / 2) * end.baseH * end.s).toBeCloseTo(250, 3);
    // A frame-shaped box lands exactly on the frame.
    const exact = zoomFrame(400, 500, 3000, 4000, { x: 0.2, y: 0.1, w: 0.5, h: 0.5 * (3000 / 4000) / 0.8 }, 1);
    expect(exact.tx + 0.2 * exact.baseW * exact.s).toBeCloseTo(0, 3);
    expect(exact.ty + 0.1 * exact.baseH * exact.s).toBeCloseTo(0, 3);
    const mid = zoomFrame(400, 500, 3000, 4000, box, 0.5);
    expect(mid.s).toBeGreaterThan(1);
    expect(mid.s).toBeLessThan(end.s);
  });
});

describe("hair crop store", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "hair-"));
  });
  afterEach(() => fs.rm(dir, { recursive: true, force: true }));
  const photo = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 120, g: 90, b: 60 } } }).jpeg().toBuffer();

  it("cuts the box out of the photo and keeps it small", async () => {
    const c = await cropToBox(await photo(3000, 4000), { x: 0.25, y: 0.05, w: 0.5, h: 0.5 * (3000 / 4000) / 0.8 });
    expect(Math.max(c.width, c.height)).toBeLessThanOrEqual(1536);
    expect(c.width / c.height).toBeCloseTo(0.8, 1);
    const meta = await sharp(c.jpeg).metadata();
    expect(meta.exif).toBeUndefined();
    const small = await cropToBox(await photo(400, 500), { x: 0, y: 0, w: 1, h: 1 });
    expect(small.width).toBe(400); // never enlarged
  });
  it("saves one crop, replaces it, and says when it didn't change", async () => {
    expect(await readHairSource(dir)).toBeNull();
    const a = await putHairSource(dir, Buffer.from("one"), { from: "face", box: { x: 0, y: 0, w: 1, h: 1 }, width: 10, height: 12 });
    expect(a.changed).toBe(true);
    const same = await putHairSource(dir, Buffer.from("one"), { from: "face", box: { x: 0, y: 0, w: 1, h: 1 }, width: 10, height: 12 });
    expect(same.changed).toBe(false);
    expect(same.entry.file).toBe(a.entry.file);
    const b = await putHairSource(dir, Buffer.from("two"), { from: "front", box: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, width: 20, height: 25 });
    expect(b.changed).toBe(true);
    await expect(fs.stat(path.join(dir, a.entry.file))).rejects.toThrow();
    expect(await readHairSource(dir)).toMatchObject({ from: "front", width: 20 });
    expect(await removeHairSource(dir)).toBe(true);
    expect(await readHairSource(dir)).toBeNull();
    expect(await removeHairSource(dir)).toBe(false);
  });
  it("keeps the photo added in the hairstyles sheet in its own file, replaces it and deletes the old one", async () => {
    expect(await readHairPhoto(dir)).toBeNull();
    const a = await putHairPhoto(dir, Buffer.from("one"), { width: 600, height: 800 });
    expect(a.file).toMatch(/^photo-/);
    const b = await putHairPhoto(dir, Buffer.from("two"), { width: 300, height: 400 });
    await expect(fs.stat(path.join(dir, a.file))).rejects.toThrow();
    expect((await fs.readFile(path.join(dir, b.file))).toString()).toBe("two");
    expect(await readHairPhoto(dir)).toEqual(b);
    // It never shares a file with the crop.
    const crop = await putHairSource(dir, Buffer.from("crop"), { from: "own", box: { x: 0, y: 0, w: 1, h: 1 }, width: 1, height: 1 });
    expect(crop.entry.file).not.toBe(b.file);
    expect(await removeHairPhoto(dir)).toBe(true);
    expect(await readHairPhoto(dir)).toBeNull();
    expect(await readHairSource(dir)).not.toBeNull(); // removing the photo leaves the crop for the caller to remove
    expect(await removeHairPhoto(dir)).toBe(false);
  });
  it("never trusts a photo index that points outside its folder", async () => {
    await fs.writeFile(path.join(dir, "photo.json"), JSON.stringify({ file: "../../etc/passwd", width: 1, height: 1 }));
    expect(await readHairPhoto(dir)).toBeNull();
  });
  it("never trusts an index that points outside its folder", async () => {
    await fs.writeFile(path.join(dir, "source.json"), JSON.stringify({ file: "../../etc/passwd", from: "face", box: { x: 0, y: 0, w: 1, h: 1 }, width: 1, height: 1, sha: "x" }));
    expect(await readHairSource(dir)).toBeNull();
  });
});

describe("renderHair", () => {
  let db: ReturnType<typeof makeTestDb>;
  let deps: HairDeps;
  let saved: string[];
  let source: HairSourcePath;
  const clock = new Date(2026, 11, 13, 9).getTime();

  beforeEach(() => {
    db = makeTestDb();
    saved = [];
    source = { path: "uploads/u1/hair/source-1.jpg", width: 1200, height: 1500 };
    db.insert(schema.profiles).values({ userId: "u1", settings: { portraitRenders: true } }).run();
    ai.generatePortrait.mockReset();
    let n = 0;
    ai.generatePortrait.mockImplementation(async () => ({ data: Buffer.from(`hair-${n++}`), mediaType: "image/png", provider: "gemini" }));
    ai.portraitAvailable.mockReset();
    ai.portraitAvailable.mockImplementation(() => true);
    deps = {
      db,
      loadImage: vi.fn(async (rel: string) => Buffer.from(`bytes:${rel}`)),
      prepare: vi.fn(async (b: Buffer) => ({ data: b.toString("base64"), mediaType: "image/jpeg" as const })),
      saveRender: vi.fn(async (u: string, key: string) => {
        const p = `uploads/${u}/portrait/${key.slice(0, 8)}-${saved.length}.png`;
        saved.push(p);
        return p;
      }),
      exists: vi.fn(async (rel: string) => saved.includes(rel)),
      now: () => clock,
      limit: 5,
      model: "img-model",
      hairSource: vi.fn(async () => source),
    };
  });

  const rows = () => db.select().from(schema.portraits).all();

  it("edits the person's own head crop for the style asked, nothing else, and caches it", async () => {
    const r = await renderHair(deps, "u1", { styleId: "quiff" });
    expect(r).toMatchObject({ cached: false, styleId: "quiff", sourcePath: source!.path });
    expect(ai.generatePortrait).toHaveBeenCalledTimes(1);
    expect(imagesOf(0)).toEqual(["bytes:uploads/u1/hair/source-1.jpg"]);
    expect(textOf(0)).toMatch(/styled as quiff/);
    expect(ai.generatePortrait.mock.calls[0][0]).toMatchObject({ aspectRatio: "4:5", task: "portrait" });
    expect(rows()).toHaveLength(1);
    expect(rows()[0].itemKey).toBe("hair:quiff");
    expect((await renderHair(deps, "u1", { styleId: "quiff" })).cached).toBe(true);
    expect(ai.generatePortrait).toHaveBeenCalledTimes(1);
  });

  it("each style is its own render, only when asked", async () => {
    const a = await renderHair(deps, "u1", { styleId: "quiff" });
    const b = await renderHair(deps, "u1", { styleId: "buzz-cut" });
    expect(b.imagePath).not.toBe(a.imagePath);
    expect(ai.generatePortrait).toHaveBeenCalledTimes(2);
    const s = await hairStatus(deps, "u1");
    expect(Object.keys(s.results).sort()).toEqual(["buzz-cut", "quiff"]);
    expect(s).toMatchObject({ hasSource: true, rendering: true, provider: "gemini", sourcePath: source!.path });
    expect(ai.generatePortrait).toHaveBeenCalledTimes(2); // status never calls the model
  });

  it("a different crop (another photo or box) starts again", async () => {
    await renderHair(deps, "u1", { styleId: "quiff" });
    deps.loadImage = vi.fn(async (rel: string) => Buffer.from(`other:${rel}`));
    expect((await renderHair(deps, "u1", { styleId: "quiff" })).cached).toBe(false);
    expect(Object.keys((await hairStatus(deps, "u1")).results)).toEqual(["quiff"]);
  });

  it("Make another keeps the old take as history and uses the new one", async () => {
    const first = await renderHair(deps, "u1", { styleId: "bob" });
    const second = await renderHair(deps, "u1", { styleId: "bob", regenerate: true });
    expect(second.cached).toBe(false);
    expect(second.imagePath).not.toBe(first.imagePath);
    expect((await hairStatus(deps, "u1")).results.bob).toBe(second.imagePath);
  });

  it("rejects an unknown style and a missing crop", async () => {
    await expect(renderHair(deps, "u1", { styleId: "mullet-9000" })).rejects.toMatchObject({ code: "failed", status: 400 });
    source = null;
    await expect(renderHair(deps, "u1", { styleId: "quiff" })).rejects.toMatchObject({ code: "no-photo" });
    expect(await hairStatus(deps, "u1")).toMatchObject({ hasSource: false, results: {}, sourcePath: null });
  });

  it("refuses to spend when renders are off or there is no key, and still shows what was made", async () => {
    const r = await renderHair(deps, "u1", { styleId: "quiff" });
    db.update(schema.profiles).set({ settings: {} }).where(eq(schema.profiles.userId, "u1")).run();
    expect(await renderHair(deps, "u1", { styleId: "quiff" })).toMatchObject({ cached: true, imagePath: r.imagePath });
    await expect(renderHair(deps, "u1", { styleId: "bob" })).rejects.toMatchObject({ code: "off" });
    db.update(schema.profiles).set({ settings: { portraitRenders: true } }).where(eq(schema.profiles.userId, "u1")).run();
    ai.portraitAvailable.mockImplementation(() => false);
    await expect(renderHair(deps, "u1", { styleId: "bob" })).rejects.toMatchObject({ code: "no-provider" });
    expect(ai.generatePortrait).toHaveBeenCalledTimes(1);
  });

  it("counts against the shared daily cap and stops at it without storing anything", async () => {
    deps.limit = 0;
    await expect(renderHair(deps, "u1", { styleId: "quiff" })).rejects.toMatchObject({ code: "cap" });
    expect(ai.generatePortrait).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(0);
    expect(inFlight.tryAcquire("u1")).toBe(true);
    inFlight.release("u1");
  });

  it("a safety block, a failed call and an empty image store nothing and release the guard", async () => {
    ai.generatePortrait.mockRejectedValueOnce(new ai.AiResponseError("declined", "gemini", "refusal"));
    await expect(renderHair(deps, "u1", { styleId: "quiff" })).rejects.toMatchObject({ code: "failed", message: expect.stringMatching(/declined to edit this photo.*hair fully in view/) });
    ai.generatePortrait.mockRejectedValueOnce(new ai.AiResponseError("no image", "gemini", "empty"));
    await expect(renderHair(deps, "u1", { styleId: "quiff" })).rejects.toMatchObject({ code: "failed", message: expect.stringMatching(/clearer, closer photo/) });
    ai.generatePortrait.mockResolvedValueOnce({ data: Buffer.alloc(0), mediaType: "image/png", provider: "gemini" });
    await expect(renderHair(deps, "u1", { styleId: "quiff" })).rejects.toMatchObject({ code: "failed" });
    expect(rows()).toHaveLength(0);
    expect(saved).toHaveLength(0);
    expect(inFlight.tryAcquire("u1")).toBe(true);
    inFlight.release("u1");
  });

  it("is busy while another render holds the guard, and identical requests share one call", async () => {
    expect(inFlight.tryAcquire("u1")).toBe(true);
    try {
      await expect(renderHair(deps, "u1", { styleId: "quiff" })).rejects.toMatchObject({ code: "busy" });
    } finally {
      inFlight.release("u1");
    }
    const [a, b] = await Promise.all([renderHair(deps, "u1", { styleId: "pixie" }), renderHair(deps, "u1", { styleId: "pixie" })]);
    expect(ai.generatePortrait).toHaveBeenCalledTimes(1);
    expect(b.imagePath).toBe(a.imagePath);
  });

  it("forgetting deletes the files of this person's hairstyle renders only, and keeps the rows", async () => {
    const a = await renderHair(deps, "u1", { styleId: "quiff" });
    const b = await renderHair(deps, "u1", { styleId: "bob" });
    const removed: string[] = [];
    expect(await forgetHairRenders(db, "u1", async (rel) => (removed.push(rel), true))).toBe(2);
    expect(removed.sort()).toEqual([a.imagePath, b.imagePath].sort());
    expect(rows()).toHaveLength(2);
    expect(await forgetHairRenders(db, "u2", async () => true)).toBe(0);
  });
});
