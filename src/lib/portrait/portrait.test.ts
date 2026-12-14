import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "../db/schema";
import { makeTestDb, addItem } from "../tryon/test-db";
import { createGeminiAdapter } from "../ai/gemini";
import { geminiPortraitModel } from "../ai/config";
import { ANGLES, ANGLE_CAMERA, identityHash, itemKeyOf, measurementHints, portraitKey, portraitPrompt, referenceRoles, PORTRAIT_PROMPT_VERSION, PORTRAIT_CACHE_EPOCH } from "./core";

const ai = vi.hoisted(() => {
  class AiUnavailableError extends Error {}
  class AiResponseError extends Error {
    constructor(m: string, readonly provider: string) {
      super(m);
    }
  }
  class AiRequestError extends Error {
    constructor(m: string, readonly provider: string, readonly kind: string) {
      super(m);
    }
  }
  return {
    AiUnavailableError,
    AiResponseError,
    AiRequestError,
    generateTryOn: vi.fn(),
    generatePortrait: vi.fn(),
    portraitAvailable: vi.fn(() => true),
    resolveImageProvider: vi.fn((): string | null => "gemini"),
  };
});
vi.mock("@/lib/ai/provider", () => ai);

import { PORTRAIT_NO_PHOTO, PORTRAIT_NO_PROVIDER, PORTRAIT_RENDERS_OFF, portraitStatus, renderPortrait, rendersOn, type PortraitDeps } from "./service";
import { inFlight, runTryOn, type TryOnDeps } from "../tryon/service";

type Parts = { type: string; text?: string; data?: string }[];
const textOf = (call: number) => (ai.generatePortrait.mock.calls[call][0].parts as Parts)[0].text!;
const imagesOf = (call: number) =>
  (ai.generatePortrait.mock.calls[call][0].parts as Parts).filter((p) => p.type === "image").map((p) => Buffer.from(p.data!, "base64").toString());

describe("portrait core", () => {
  it("describes every angle by the picture edge it faces, so left and right are mirror images", () => {
    expect(ANGLE_CAMERA["three-quarter-left"]).toMatch(/LEFT edge of the picture/);
    expect(ANGLE_CAMERA["side-left"]).toMatch(/LEFT edge of the picture/);
    expect(ANGLE_CAMERA["three-quarter-right"]).toMatch(/RIGHT edge of the picture/);
    expect(ANGLE_CAMERA["side-right"]).toMatch(/RIGHT edge of the picture/);
  });

  it("has the six angles in turn order", () => {
    expect(ANGLES).toEqual(["front", "three-quarter-left", "side-left", "back", "side-right", "three-quarter-right"]);
  });
  it("itemKey is order-insensitive and base when empty", () => {
    expect(itemKeyOf(null)).toBe("base");
    expect(itemKeyOf([])).toBe("base");
    expect(itemKeyOf(["b", "a", "a"])).toBe("a,b");
  });
  it("identity hash changes with any photo, hint, model or version", () => {
    const base = { front: new Uint8Array([1]), faces: [new Uint8Array([9])], hints: "h", model: "m" };
    const k = identityHash(base);
    expect(identityHash({ ...base })).toBe(k);
    expect(identityHash({ ...base, front: new Uint8Array([2]) })).not.toBe(k);
    expect(identityHash({ ...base, side: new Uint8Array([3]) })).not.toBe(k);
    expect(identityHash({ ...base, back: new Uint8Array([3]) })).not.toBe(k);
    expect(identityHash({ ...base, faces: [] })).not.toBe(k);
    expect(identityHash({ ...base, hints: "x" })).not.toBe(k);
    expect(identityHash({ ...base, model: "other" })).not.toBe(k);
    expect(identityHash({ ...base, promptVersion: PORTRAIT_CACHE_EPOCH + 1 })).not.toBe(k); // deliberate epoch bump
  });
  it("prompt changes don't invalidate cached portraits: the key uses the frozen cache epoch", () => {
    const base = { front: new Uint8Array([1]), hints: "h", model: "m" };
    // Default = the frozen epoch, so bumping PORTRAIT_PROMPT_VERSION alone keeps every cached render valid.
    expect(identityHash(base)).toBe(identityHash({ ...base, promptVersion: PORTRAIT_CACHE_EPOCH }));
    // Frozen at 4: renders cached under prompt v4 (before the epoch existed) keep the same key.
    expect(PORTRAIT_CACHE_EPOCH).toBe(4);
    expect(identityHash(base)).toBe(identityHash({ ...base, promptVersion: 4 }));
    expect(PORTRAIT_PROMPT_VERSION).toBeGreaterThanOrEqual(PORTRAIT_CACHE_EPOCH);
  });
  it("portrait keys differ per angle and per front render; non-front needs the front", () => {
    const f = portraitKey("id", "base", "front");
    expect(portraitKey("id", "base", "back", "a.png")).not.toBe(portraitKey("id", "base", "back", "b.png"));
    expect(portraitKey("id", "base", "back", "a.png")).not.toBe(f);
    expect(portraitKey("id", "x,y", "front")).not.toBe(f);
    expect(() => portraitKey("id", "base", "back")).toThrow();
  });
  it("measurement hints are short and literal", () => {
    expect(measurementHints({ heightCm: 178.4, chestCm: 98, waistCm: 82 })).toBe("height about 178 cm; chest 98, waist 82 cm");
    expect(measurementHints({})).toBe("");
  });
  it("front references are the person's photos; other angles lead with the front render", () => {
    expect(referenceRoles("front", { side: true, back: true, faces: 2 })).toEqual(["front-photo", "side-photo", "back-photo", "face-photo", "face-photo"]);
    expect(referenceRoles("side-left", { side: true, back: false, faces: 1 })).toEqual(["front-render", "side-photo", "face-photo"]);
    expect(referenceRoles("back", { side: true, back: true, faces: 2 })).toEqual(["front-render", "back-photo", "side-photo"]);
    // Guided captures come right after the canonical image; a real face frame trims the straight-on face photos.
    expect(referenceRoles("side-right", { side: true, back: false, faces: 3, captureBody: true, captureFace: true })).toEqual(["front-render", "capture-body", "capture-face", "side-photo", "face-photo"]);
    expect(referenceRoles("front", { side: false, back: false, faces: 1, captureBody: true })).toEqual(["front-photo", "capture-body", "face-photo"]);
    expect(referenceRoles("back", { side: false, back: true, faces: 2, captureBody: true })).toEqual(["front-render", "capture-body", "back-photo"]);
  });
  it("prompt carries identity, framing, backdrop and angle rules", () => {
    const front = portraitPrompt({ angle: "front", refs: [{ role: "front-photo" }, { role: "garment", description: "navy blazer", categoryGroup: "outerwear" }], hints: "height about 170 cm", base: false });
    expect(front).toMatch(/Preserve the person's identity exactly/);
    expect(front).toMatch(/Do not slim, beautify, age/);
    expect(front).toMatch(/head to toe/);
    expect(front).toMatch(/very light neutral grey studio backdrop/);
    expect(front).toMatch(/high-key/);
    expect(front).toMatch(/3:4/);
    expect(front).toMatch(/Never: text/);
    expect(front).toContain("Image 2: a clothing item to wear, navy blazer (outerwear)");
    expect(front).toContain("height about 170 cm");
    const side = portraitPrompt({ angle: "side-left", refs: [{ role: "front-render" }], base: true });
    expect(side).toMatch(/same person, the same outfit, the same lighting/);
    expect(side).toMatch(/nose points at the left edge of the image/);
    expect(side).toMatch(/Image 1: the finished FRONT render/);
    expect(portraitPrompt({ angle: "front", refs: [{ role: "front-photo" }], base: true })).toMatch(/plain, well-fitting neutral clothes/);
  });
});

describe("gemini portrait adapter", () => {
  it("sends the ordered parts to the portrait model at 3:4", async () => {
    let sent: Record<string, unknown> = {};
    const png = Buffer.from("png").toString("base64");
    const client = {
      models: {
        generateContent: (async (p: Record<string, unknown>) => {
          sent = p;
          return { candidates: [{ finishReason: "STOP", content: { parts: [{ inlineData: { mimeType: "image/png", data: png } }] } }] };
        }) as never,
      },
    };
    const img = { type: "image" as const, mediaType: "image/jpeg" as const, data: "AA==" };
    const r = await createGeminiAdapter(client, { env: { GEMINI_PORTRAIT_MODEL: "portrait-model" } }).generatePortrait({ parts: [{ type: "text", text: "go" }, img] });
    expect(r.data.toString()).toBe("png");
    expect(sent.model).toBe("portrait-model");
    expect((sent.config as { imageConfig: { aspectRatio: string } }).imageConfig.aspectRatio).toBe("3:4");
    expect(geminiPortraitModel({ GEMINI_IMAGE_MODEL: "img" })).toBe("img");
  });
});

describe("renderPortrait", () => {
  let db: ReturnType<typeof makeTestDb>;
  let deps: PortraitDeps;
  let saved: string[];
  let clock: number;

  beforeEach(() => {
    db = makeTestDb();
    saved = [];
    clock = new Date(2026, 10, 29, 9).getTime();
    db.insert(schema.profiles)
      .values({ userId: "u1", bodyPhotos: { front: "uploads/u1/profile/front.jpg", side: "uploads/u1/profile/side.jpg" }, facePhotos: ["uploads/u1/profile/face.jpg"], measurements: { heightCm: 175 }, settings: { portraitRenders: true } })
      .run();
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
    };
  });

  const look = () => [addItem(db, "u1", { categoryGroup: "bottom", name: "Jeans" }), addItem(db, "u1", { categoryGroup: "top", name: "Tee", cutoutImage: "uploads/u1/tee-cut.png" })];

  it("renders the front from the person's photos with identity rules, then caches", async () => {
    const ids = look();
    const r = await renderPortrait(deps, "u1", { itemIds: ids, angle: "front" });
    expect(r).toMatchObject({ angle: "front", cached: false, usage: { used: 1, limit: 5 } });
    expect(imagesOf(0)).toEqual([
      "bytes:uploads/u1/profile/front.jpg",
      "bytes:uploads/u1/profile/side.jpg",
      "bytes:uploads/u1/profile/face.jpg",
      "bytes:uploads/u1/tee-cut.png",
      `bytes:uploads/u1/${ids[0]}.webp`,
    ]);
    expect(textOf(0)).toMatch(/Preserve the person's identity exactly/);
    expect(textOf(0)).toContain("height about 175 cm");
    expect(ai.generatePortrait.mock.calls[0][0].aspectRatio).toBe("3:4");

    const again = await renderPortrait(deps, "u1", { itemIds: [...ids].reverse(), angle: "front" });
    expect(again).toMatchObject({ cached: true, imagePath: r.imagePath });
    expect(ai.generatePortrait).toHaveBeenCalledTimes(1);
  });

  it("never renders a non-front angle without the front: renders front first, then uses it as the reference", async () => {
    const r = await renderPortrait(deps, "u1", { itemIds: null, angle: "side-left" });
    expect(r.angle).toBe("side-left");
    expect(ai.generatePortrait).toHaveBeenCalledTimes(2);
    expect(textOf(0)).toMatch(/faces the camera squarely/);
    expect(textOf(0)).toMatch(/plain, well-fitting neutral clothes/);
    expect(textOf(1)).toMatch(/same person, the same outfit, the same lighting/);
    expect(textOf(1)).toMatch(/nose points at the left edge of the image/);
    // image 1 of the side render is the saved front render
    expect(imagesOf(1)[0]).toBe(`bytes:${saved[0]}`);
    expect(imagesOf(1)).toContain("bytes:uploads/u1/profile/face.jpg");
    expect(r.usage.used).toBe(2);

    const status = await portraitStatus(deps, "u1", null);
    expect(status.angles.front).toBe(saved[0]);
    expect(status.angles["side-left"]).toBe(saved[1]);
    expect(status.angles.back).toBeNull();
    expect(status).toMatchObject({ hasPhoto: true, provider: "gemini" });
  });

  it("regenerating the front makes the other angles re-render against the new front", async () => {
    await renderPortrait(deps, "u1", { itemIds: null, angle: "back" });
    const fresh = await renderPortrait(deps, "u1", { itemIds: null, angle: "front", regenerate: true });
    expect(fresh.cached).toBe(false);
    const status = await portraitStatus(deps, "u1", null);
    expect(status.angles.front).toBe(fresh.imagePath);
    expect(status.angles.back).toBeNull();
    expect(db.select().from(schema.portraits).all()).toHaveLength(3); // history kept
  });

  it("a new photo invalidates the cache", async () => {
    const first = await renderPortrait(deps, "u1", { itemIds: null, angle: "front" });
    db.update(schema.profiles).set({ bodyPhotos: { front: "uploads/u1/profile/front-2.jpg" } }).where(eq(schema.profiles.userId, "u1")).run();
    const second = await renderPortrait(deps, "u1", { itemIds: null, angle: "front" });
    expect(second.cached).toBe(false);
    expect(second.imagePath).not.toBe(first.imagePath);
  });

  it("shares the daily cap with try-on", async () => {
    ai.generateTryOn.mockImplementation(async () => ({ data: Buffer.from("t"), mediaType: "image/png", provider: "gemini" }));
    const tryDeps: TryOnDeps = { ...deps, saveRender: deps.saveRender };
    for (let i = 0; i < 4; i++) await runTryOn(tryDeps, "u1", { itemIds: look() });
    const r = await renderPortrait(deps, "u1", { itemIds: null, angle: "front" });
    expect(r.usage).toEqual({ used: 5, limit: 5, remaining: 0 });
    await expect(renderPortrait(deps, "u1", { itemIds: null, angle: "back" })).rejects.toMatchObject({ code: "cap", status: 429 });
    // cached frames stay free at the cap
    expect((await renderPortrait(deps, "u1", { itemIds: null, angle: "front" })).cached).toBe(true);
    await expect(runTryOn(tryDeps, "u1", { itemIds: look() })).rejects.toMatchObject({ code: "cap" });
  });

  it("new renders are off unless turned on: nothing is generated, but cached renders are still served", async () => {
    const made = await renderPortrait(deps, "u1", { itemIds: null, angle: "front" });
    const calls = ai.generatePortrait.mock.calls.length;
    db.update(schema.profiles).set({ settings: {} }).where(eq(schema.profiles.userId, "u1")).run();
    const again = await renderPortrait(deps, "u1", { itemIds: null, angle: "front" });
    expect(again).toMatchObject({ imagePath: made.imagePath, cached: true });
    await expect(renderPortrait(deps, "u1", { itemIds: null, angle: "back" })).rejects.toMatchObject({ code: "off", status: 409, message: PORTRAIT_RENDERS_OFF });
    await expect(renderPortrait(deps, "u1", { itemIds: null, angle: "front", regenerate: true })).rejects.toMatchObject({ code: "off" });
    await expect(renderPortrait(deps, "u1", { itemIds: look(), angle: "front" })).rejects.toMatchObject({ code: "off" });
    expect(ai.generatePortrait.mock.calls.length).toBe(calls);
    expect(rendersOn({})).toBe(false);
    expect(rendersOn({ portraitRenders: true })).toBe(true);
  });

  it("no Gemini key is a typed no-provider error", async () => {
    ai.portraitAvailable.mockImplementation(() => false);
    await expect(renderPortrait(deps, "u1", { itemIds: null, angle: "front" })).rejects.toMatchObject({ code: "no-provider", status: 503, message: PORTRAIT_NO_PROVIDER });
    expect((await portraitStatus(deps, "u1", null)).provider).toBeNull();
    expect(ai.generatePortrait).not.toHaveBeenCalled();
  });

  it("asks for a front photo when missing", async () => {
    db.update(schema.profiles).set({ bodyPhotos: {} }).where(eq(schema.profiles.userId, "u1")).run();
    await expect(renderPortrait(deps, "u1", { itemIds: null, angle: "front" })).rejects.toMatchObject({ code: "no-photo", message: PORTRAIT_NO_PHOTO });
    expect((await portraitStatus(deps, "u1", null)).hasPhoto).toBe(false);
  });

  it("maps provider errors, does not count failures and releases the guard", async () => {
    ai.generatePortrait.mockRejectedValueOnce(new ai.AiResponseError("refused", "gemini"));
    await expect(renderPortrait(deps, "u1", { itemIds: null, angle: "front" })).rejects.toMatchObject({ code: "failed", status: 502 });
    ai.generatePortrait.mockRejectedValueOnce(new ai.AiRequestError("429", "gemini", "rate_limit"));
    await expect(renderPortrait(deps, "u1", { itemIds: null, angle: "front" })).rejects.toMatchObject({ code: "failed", status: 503 });
    expect((await portraitStatus(deps, "u1", null)).usage.used).toBe(0);
    expect(inFlight.has("u1")).toBe(false);
  });

  it("shares the in-flight guard with try-on", async () => {
    let release!: () => void;
    ai.generatePortrait.mockImplementationOnce(() => new Promise((res) => (release = () => res({ data: Buffer.from("x"), mediaType: "image/png", provider: "gemini" }))));
    const first = renderPortrait(deps, "u1", { itemIds: null, angle: "front" });
    await vi.waitFor(() => expect(ai.generatePortrait).toHaveBeenCalled());
    await expect(runTryOn({ ...deps }, "u1", { itemIds: look() })).rejects.toMatchObject({ code: "busy" });
    // A different look is a different render: busy while this one runs.
    const otherLook = look();
    await expect(renderPortrait(deps, "u1", { itemIds: otherLook, angle: "front" })).rejects.toMatchObject({ code: "busy" });
    // The back needs this front: it waits for it instead of failing, then renders only the back.
    const back = renderPortrait(deps, "u1", { itemIds: null, angle: "back" });
    release();
    await first;
    expect((await back).angle).toBe("back");
    expect(ai.generatePortrait).toHaveBeenCalledTimes(2);
  });

  it("with guided captures: each angle gets the real frames from that angle, after the front render", async () => {
    const f = (kind: "face" | "body", target: number, yaw = target) => ({
      id: `${kind}:${target}`, kind, target, yaw, pitch: 0, path: `uploads/u1/profile/captures/s1/${kind}_${target}.jpg`, sha: "a".repeat(64), manual: false,
    });
    const frames = [f("face", 0), f("face", 60, 58), f("face", -90, -84), f("body", 0), f("body", 90, 93), f("body", 180), f("body", 270)];
    deps.loadCaptures = vi.fn(async () => frames);
    await renderPortrait(deps, "u1", { itemIds: null, angle: "side-left" });
    // front: front photo, then the straight-on body and face frames
    expect(imagesOf(0).slice(0, 3)).toEqual([
      "bytes:uploads/u1/profile/front.jpg",
      "bytes:uploads/u1/profile/captures/s1/body_0.jpg",
      "bytes:uploads/u1/profile/captures/s1/face_0.jpg",
    ]);
    // side-left: front render first (outfit canon), then the real side frames
    expect(imagesOf(1).slice(0, 3)).toEqual([`bytes:${saved[0]}`, "bytes:uploads/u1/profile/captures/s1/body_90.jpg", "bytes:uploads/u1/profile/captures/s1/face_60.jpg"]);
    expect(textOf(1)).toMatch(/Image 2: a REAL photo of this person from this same angle \(turned 93 degrees, nose toward the LEFT edge of the picture\)\. Match face shape, ears, profile, hair and body depth exactly/);
    expect(textOf(1)).toMatch(/Image 3: a REAL close photo of this person's face/);
    expect(textOf(1)).toMatch(/Image 1 stays the reference for the outfit, lighting/);

    await renderPortrait(deps, "u1", { itemIds: null, angle: "back" });
    expect(imagesOf(2).slice(0, 2)).toEqual([`bytes:${saved[0]}`, "bytes:uploads/u1/profile/captures/s1/body_180.jpg"]);
    expect(textOf(2)).toMatch(/a REAL photo of this person from behind/);
    expect(imagesOf(2).some((x) => x.includes("face_"))).toBe(false);
  });

  it("a recapture re-renders (capture hashes are in the cache key); a frame missing on disk is skipped", async () => {
    const frame = { id: "body:0", kind: "body" as const, target: 0, yaw: 0, pitch: null, path: "uploads/u1/profile/captures/s1/body_0.jpg", sha: "a".repeat(64), manual: false };
    deps.loadCaptures = vi.fn(async () => [frame]);
    const first = await renderPortrait(deps, "u1", { itemIds: null, angle: "front" });
    deps.loadCaptures = vi.fn(async () => [{ ...frame, sha: "b".repeat(64) }]);
    const second = await renderPortrait(deps, "u1", { itemIds: null, angle: "front" });
    expect(second.cached).toBe(false);
    expect(second.imagePath).not.toBe(first.imagePath);
    deps.loadImage = vi.fn(async (rel: string) => {
      if (rel.includes("captures")) throw new Error("gone");
      return Buffer.from(`bytes:${rel}`);
    });
    deps.loadCaptures = vi.fn(async () => [{ ...frame, sha: "c".repeat(64) }]);
    await renderPortrait(deps, "u1", { itemIds: null, angle: "front" });
    expect(imagesOf(2).some((x) => x.includes("captures"))).toBe(false);
    expect(textOf(2)).not.toMatch(/REAL photo/);
  });

  it("ignores other users' items", async () => {
    const theirs = addItem(db, "u2", { categoryGroup: "top" });
    await expect(renderPortrait(deps, "u1", { itemIds: [theirs], angle: "front" })).rejects.toMatchObject({ code: "no-items" });
  });
});

describe("facing check", () => {
  it("flips only side and three-quarter renders that face the opposite edge", async () => {
    const { shouldFlip, expectedFacing } = await import("./core");
    expect(expectedFacing("front")).toBeNull();
    expect(expectedFacing("back")).toBeNull();
    expect(shouldFlip("three-quarter-right", "left")).toBe(true);
    expect(shouldFlip("three-quarter-right", "right")).toBe(false);
    expect(shouldFlip("side-left", "right")).toBe(true);
    expect(shouldFlip("side-left", "unknown")).toBe(false);
    expect(shouldFlip("side-left", "camera")).toBe(false);
    expect(shouldFlip("front", "left")).toBe(false);
  });
});
