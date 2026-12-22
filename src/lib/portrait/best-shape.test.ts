import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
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

import { portraitKey } from "./core";
import { BEST_SHAPE_ITEM_KEY, BEST_SHAPE_NOTE, bestShapeKey, bestShapePrompt, ratioFor } from "./best-shape";
import { putBestPhoto, readBestPhotos, removeBestPhoto } from "./best-shape-photos";
import { bestShapeStatus, forgetBestShapeRenders, renderBestShape, type BestPhotoPaths, type BestShapeDeps } from "./best-shape-service";
import { inFlight } from "../tryon/service";

type Parts = { type: string; text?: string; data?: string }[];
const textOf = (call: number) => (ai.generatePortrait.mock.calls[call][0].parts as Parts)[0].text!;
const imagesOf = (call: number) =>
  (ai.generatePortrait.mock.calls[call][0].parts as Parts).filter((p) => p.type === "image").map((p) => Buffer.from(p.data!, "base64").toString());

describe("best shape prompt, key and ratio", () => {
  const o = { frame: "neutral" as const };

  it("changes only the build and keeps identity, pose, background and lighting", () => {
    const t = bestShapePrompt(o);
    expect(t).toMatch(/Change only body composition and posture/);
    expect(t).toMatch(/Keep exactly identical: the face/);
    expect(t).toMatch(/height, bone structure and proportions/);
    expect(t).toMatch(/tattoos, scars and birthmarks/);
    expect(t).toMatch(/the pose, the camera, the framing and scale, the room, the background and the lighting/);
  });
  it("keeps whatever the person is (or isn't) wearing, and adds nothing", () => {
    const t = bestShapePrompt(o);
    expect(t).toMatch(/Keep exactly what the person is wearing in image 1/);
    expect(t).toMatch(/bare in image 1, it stays bare in the same way/);
    expect(t).toMatch(/Do not add, remove or change any clothing/);
  });
  it("stays realistic: never extreme, never thinner for someone underweight, little change for someone already fit", () => {
    const t = bestShapePrompt(o);
    expect(t).toMatch(/never bodybuilder-level/);
    expect(t).toMatch(/do not make them thinner/);
    expect(t).toMatch(/already lean and fit, change very little/);
  });
  it("keeps each frame's own build type", () => {
    expect(bestShapePrompt({ ...o, frame: "feminine" })).toMatch(/do not add a masculine physique/);
    expect(bestShapePrompt({ ...o, frame: "masculine" })).toMatch(/Athletic, not bulky/);
    expect(bestShapePrompt(o)).toMatch(/more masculine or more feminine/);
  });
  it("numbers the side and back photos in order and says they are for understanding only", () => {
    const t = bestShapePrompt({ ...o, extras: ["left", "right", "back"] });
    expect(t).toMatch(/Image 2 is a photo of the same person's LEFT side\. Image 3 is a photo of the same person's RIGHT side\. Image 4 is a photo of the same person from BEHIND\./);
    expect(t).toMatch(/return only the front view/);
    expect(bestShapePrompt({ ...o, extras: ["back"] })).toMatch(/Image 2 is a photo of the same person from BEHIND/);
    expect(bestShapePrompt(o)).not.toMatch(/Image 2/);
  });
  it("mentions hints only when there are some", () => {
    expect(bestShapePrompt({ ...o, hints: "height about 175 cm" })).toContain("height about 175 cm");
    expect(bestShapePrompt(o)).not.toMatch(/Body hints/);
  });
  it("is not the portrait prompt: it never tells the model to keep the build as it is", () => {
    expect(bestShapePrompt(o)).not.toMatch(/Do not slim/);
  });
  it("keys never collide with portrait keys and follow every input", () => {
    const base = { photos: { front: "a", left: "b" }, ratio: "3:4", frame: "neutral" as const, hints: "h", model: "m", size: "1K" };
    const k = bestShapeKey(base);
    expect(k.startsWith("best:")).toBe(true);
    expect(k).not.toBe(portraitKey("id", "base", "front"));
    expect(bestShapeKey({ ...base })).toBe(k);
    for (const change of [
      { photos: { front: "x", left: "b" } },
      { photos: { front: "a" } },
      { photos: { front: "a", left: "b", back: "c" } },
      { photos: { front: "a", right: "b" } },
      { ratio: "2:3" },
      { frame: "feminine" as const },
      { hints: "x" },
      { model: "n" },
      { size: "2K" },
    ]) {
      expect(bestShapeKey({ ...base, ...change })).not.toBe(k);
    }
  });
  it("picks the supported ratio closest to the photo's own shape", () => {
    expect(ratioFor(3000, 4000)).toBe("3:4");
    expect(ratioFor(1080, 1920)).toBe("9:16");
    expect(ratioFor(2000, 3000)).toBe("2:3");
    expect(ratioFor(1000, 1000)).toBe("1:1");
    expect(ratioFor(4000, 5000)).toBe("4:5");
    expect(ratioFor(4000, 3000)).toBe("1:1"); // a landscape photo falls back to the widest ratio offered
    expect(ratioFor(0, 0)).toBe("3:4");
  });
  it("labels the result as an illustration", () => {
    expect(BEST_SHAPE_NOTE).toMatch(/illustration/);
    expect(BEST_SHAPE_NOTE).toMatch(/isn't a prediction/);
  });
});

describe("best shape photo store", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "bsp-"));
  });
  afterEach(() => fs.rm(dir, { recursive: true, force: true }));

  it("saves one photo per kind, replaces it and deletes the old file", async () => {
    expect(await readBestPhotos(dir)).toEqual({});
    const a = await putBestPhoto(dir, "front", Buffer.from("one"), { width: 300, height: 400 });
    expect(a.front).toMatchObject({ width: 300, height: 400 });
    await putBestPhoto(dir, "left", Buffer.from("l"), { width: 10, height: 20 });
    const b = await putBestPhoto(dir, "front", Buffer.from("two"), { width: 600, height: 800 });
    expect(b.front!.file).not.toBe(a.front!.file);
    await expect(fs.stat(path.join(dir, a.front!.file))).rejects.toThrow();
    expect((await fs.readFile(path.join(dir, b.front!.file))).toString()).toBe("two");
    expect(Object.keys(await readBestPhotos(dir)).sort()).toEqual(["front", "left"]);
  });
  it("removes a photo and its file, and keeps the others", async () => {
    await putBestPhoto(dir, "front", Buffer.from("f"), { width: 1, height: 2 });
    const idx = await putBestPhoto(dir, "back", Buffer.from("b"), { width: 1, height: 2 });
    const after = await removeBestPhoto(dir, "back");
    expect(after.back).toBeUndefined();
    expect(after.front).toBeDefined();
    await expect(fs.stat(path.join(dir, idx.back!.file))).rejects.toThrow();
    expect(await removeBestPhoto(dir, "back")).toEqual(after); // removing nothing is fine
  });
  it("never trusts an index that points outside its folder or at the wrong kind", async () => {
    await fs.writeFile(path.join(dir, "index.json"), JSON.stringify({ front: { file: "../../etc/passwd", width: 1, height: 1 }, left: { file: "right-abc.jpg", width: 1, height: 1 }, back: { file: "back-ok1.jpg", width: 5, height: 6 }, right: { file: "right-x.jpg", width: 0, height: 4 } }));
    expect(await readBestPhotos(dir)).toEqual({ back: { file: "back-ok1.jpg", width: 5, height: 6 } });
  });
});

describe("renderBestShape", () => {
  let db: ReturnType<typeof makeTestDb>;
  let deps: BestShapeDeps;
  let saved: string[];
  let photos: BestPhotoPaths;
  const clock = new Date(2026, 11, 13, 9).getTime();

  beforeEach(() => {
    db = makeTestDb();
    saved = [];
    photos = {
      front: { path: "uploads/u1/best-shape/front-1.jpg", width: 3000, height: 4000 },
      left: { path: "uploads/u1/best-shape/left-1.jpg", width: 3000, height: 4000 },
      back: { path: "uploads/u1/best-shape/back-1.jpg", width: 3000, height: 4000 },
    };
    db.insert(schema.profiles).values({ userId: "u1", bodyFrame: "feminine", measurements: { heightCm: 170 }, settings: { portraitRenders: true } }).run();
    ai.generatePortrait.mockReset();
    let n = 0;
    ai.generatePortrait.mockImplementation(async () => ({ data: Buffer.from(`render-${n++}`), mediaType: "image/png", provider: "gemini" }));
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
      bestPhotos: vi.fn(async () => photos),
    };
  });

  it("edits the person's own front photo, with their side and back photos as references, and caches the result", async () => {
    const r = await renderBestShape(deps, "u1");
    expect(r).toMatchObject({ cached: false, frontPath: photos.front!.path, ratio: "3:4" });
    expect(ai.generatePortrait).toHaveBeenCalledTimes(1);
    expect(imagesOf(0)).toEqual(["bytes:uploads/u1/best-shape/front-1.jpg", "bytes:uploads/u1/best-shape/left-1.jpg", "bytes:uploads/u1/best-shape/back-1.jpg"]);
    expect(textOf(0)).toMatch(/Image 2 is a photo of the same person's LEFT side\. Image 3 is a photo of the same person from BEHIND/);
    expect(textOf(0)).toMatch(/do not add a masculine physique/);
    expect(textOf(0)).toContain("height about 170 cm");
    expect(ai.generatePortrait.mock.calls[0][0]).toMatchObject({ aspectRatio: "3:4", task: "portrait" });
    expect(r.usage.used).toBe(1); // no base portrait needed any more
    expect(db.select().from(schema.portraits).where(eq(schema.portraits.itemKey, BEST_SHAPE_ITEM_KEY)).all()).toHaveLength(1);

    expect(await renderBestShape(deps, "u1")).toMatchObject({ cached: true, bestPath: r.bestPath });
    expect(ai.generatePortrait).toHaveBeenCalledTimes(1);
  });

  it("keeps the photo's own shape for the result", async () => {
    photos.front = { ...photos.front!, width: 1080, height: 1920 };
    expect((await renderBestShape(deps, "u1")).ratio).toBe("9:16");
    expect(ai.generatePortrait.mock.calls[0][0].aspectRatio).toBe("9:16");
  });

  it("works from the front photo alone", async () => {
    photos = { front: photos.front };
    await renderBestShape(deps, "u1");
    expect(imagesOf(0)).toHaveLength(1);
    expect(textOf(0)).not.toMatch(/Image 2/);
  });

  it("skips a side photo missing on disk but needs the front", async () => {
    deps.loadImage = vi.fn(async (rel: string) => {
      if (rel.includes("left")) throw new Error("gone");
      return Buffer.from(`bytes:${rel}`);
    });
    await renderBestShape(deps, "u1");
    expect(imagesOf(0)).toHaveLength(2);
    deps.loadImage = vi.fn(async () => {
      throw new Error("gone");
    });
    await expect(renderBestShape(deps, "u1", { regenerate: true })).rejects.toMatchObject({ code: "no-photo" });
  });

  it("makes a new render when any photo is added, replaced or removed", async () => {
    const first = await renderBestShape(deps, "u1");
    photos = { ...photos, right: { path: "uploads/u1/best-shape/right-1.jpg", width: 3000, height: 4000 } };
    const withRight = await renderBestShape(deps, "u1");
    expect(withRight.cached).toBe(false);
    expect(withRight.bestPath).not.toBe(first.bestPath);
    delete photos.left;
    expect((await renderBestShape(deps, "u1")).cached).toBe(false);
    expect(ai.generatePortrait).toHaveBeenCalledTimes(3);
  });

  it("reports the photos and what exists without calling the model", async () => {
    expect(await bestShapeStatus(deps, "u1")).toMatchObject({ hasPhoto: true, bestPath: null, ratio: "3:4", photos: { front: photos.front!.path, left: photos.left!.path, right: null, back: photos.back!.path } });
    const r = await renderBestShape(deps, "u1");
    ai.generatePortrait.mockClear();
    expect(await bestShapeStatus(deps, "u1")).toMatchObject({ bestPath: r.bestPath, rendering: true });
    expect(ai.generatePortrait).not.toHaveBeenCalled();
    photos = {};
    expect(await bestShapeStatus(deps, "u1")).toMatchObject({ hasPhoto: false, bestPath: null });
  });

  it("Make another keeps the old take as history and uses the new one", async () => {
    const first = await renderBestShape(deps, "u1");
    const second = await renderBestShape(deps, "u1", { regenerate: true });
    expect(second.cached).toBe(false);
    expect(second.bestPath).not.toBe(first.bestPath);
    expect(ai.generatePortrait).toHaveBeenCalledTimes(2);
    expect((await bestShapeStatus(deps, "u1")).bestPath).toBe(second.bestPath);
  });

  it("refuses to spend when new renders are off, and never calls the model", async () => {
    db.update(schema.profiles).set({ settings: {} }).where(eq(schema.profiles.userId, "u1")).run();
    await expect(renderBestShape(deps, "u1")).rejects.toMatchObject({ code: "off" });
    expect(ai.generatePortrait).not.toHaveBeenCalled();
  });

  it("still shows a best shape that was already made when renders are turned off", async () => {
    const r = await renderBestShape(deps, "u1");
    db.update(schema.profiles).set({ settings: {} }).where(eq(schema.profiles.userId, "u1")).run();
    expect(await renderBestShape(deps, "u1")).toMatchObject({ cached: true, bestPath: r.bestPath });
  });

  it("explains a missing photo and a missing key", async () => {
    photos = {};
    await expect(renderBestShape(deps, "u1")).rejects.toMatchObject({ code: "no-photo" });
    photos = { front: { path: "uploads/u1/best-shape/front-1.jpg", width: 300, height: 400 } };
    ai.portraitAvailable.mockImplementation(() => false);
    await expect(renderBestShape(deps, "u1")).rejects.toMatchObject({ code: "no-provider" });
  });

  it("counts against the shared daily cap and stops at it without storing anything", async () => {
    deps.limit = 0;
    await expect(renderBestShape(deps, "u1")).rejects.toMatchObject({ code: "cap" });
    expect(ai.generatePortrait).not.toHaveBeenCalled();
    expect(db.select().from(schema.portraits).where(eq(schema.portraits.itemKey, BEST_SHAPE_ITEM_KEY)).all()).toHaveLength(0);
    expect(inFlight.tryAcquire("u1")).toBe(true); // the guard was released
    inFlight.release("u1");
  });

  it("a failed or empty call stores nothing, spends nothing and releases the guard", async () => {
    await renderBestShape(deps, "u1");
    ai.generatePortrait.mockReset();
    ai.generatePortrait.mockRejectedValueOnce(new ai.AiResponseError("no image", "gemini"));
    await expect(renderBestShape(deps, "u1", { regenerate: true })).rejects.toMatchObject({ code: "failed" });
    ai.generatePortrait.mockResolvedValueOnce({ data: Buffer.alloc(0), mediaType: "image/png", provider: "gemini" });
    await expect(renderBestShape(deps, "u1", { regenerate: true })).rejects.toMatchObject({ code: "failed" });
    expect(db.select().from(schema.portraits).where(eq(schema.portraits.itemKey, BEST_SHAPE_ITEM_KEY)).all()).toHaveLength(1);
    expect(saved).toHaveLength(1);
    expect(inFlight.tryAcquire("u1")).toBe(true);
    inFlight.release("u1");
  });

  it("a safety block gets its own message, not the 'clearer photo' advice", async () => {
    ai.generatePortrait.mockRejectedValueOnce(new ai.AiResponseError("declined", "gemini", "refusal"));
    await expect(renderBestShape(deps, "u1")).rejects.toMatchObject({ code: "failed", message: expect.stringMatching(/declined to edit this photo.*shorts or a fitted tank/) });
    ai.generatePortrait.mockRejectedValueOnce(new ai.AiResponseError("no image", "gemini", "empty"));
    await expect(renderBestShape(deps, "u1")).rejects.toMatchObject({ code: "failed", message: expect.stringMatching(/clearer, full-length front photo/) });
    expect(db.select().from(schema.portraits).all()).toHaveLength(0);
  });

  it("forgetting the renders deletes their files but keeps the rows, so today's count can't be reset", async () => {
    const a = await renderBestShape(deps, "u1");
    const b = await renderBestShape(deps, "u1", { regenerate: true });
    const removed: string[] = [];
    expect(await forgetBestShapeRenders(db, "u1", async (rel) => (removed.push(rel), true))).toBe(2);
    expect(removed.sort()).toEqual([a.bestPath, b.bestPath].sort());
    expect(db.select().from(schema.portraits).all()).toHaveLength(2);
    // Another person's renders are untouched.
    expect(await forgetBestShapeRenders(db, "u2", async () => true)).toBe(0);
  });

  it("is busy while another render holds the guard", async () => {
    await renderBestShape(deps, "u1");
    expect(inFlight.tryAcquire("u1")).toBe(true);
    try {
      await expect(renderBestShape(deps, "u1", { regenerate: true })).rejects.toMatchObject({ code: "busy" });
    } finally {
      inFlight.release("u1");
    }
  });

  it("identical concurrent requests share one call", async () => {
    await renderBestShape(deps, "u1");
    ai.generatePortrait.mockClear();
    const [a, b] = await Promise.all([renderBestShape(deps, "u1", { regenerate: true }), renderBestShape(deps, "u1", { regenerate: true })]);
    expect(ai.generatePortrait).toHaveBeenCalledTimes(1);
    expect(b.bestPath).toBe(a.bestPath);
  });
});
