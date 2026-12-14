import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import * as schema from "../db/schema";
import { makeTestDb, addItem } from "../tryon/test-db";
import { ANGLES, type Angle } from "./core";
import { portraitPlan, portraitQuality, rendersPerTurn } from "./plan";
import { mirrorImage } from "./mirror";
import { lookCost } from "./costs";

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

import { portraitStatus, renderPortrait, type PortraitDeps } from "./service";

type Call = { imageSize: string; model: string; task?: string; parts: { type: string; data?: string }[] };
const calls = () => ai.generatePortrait.mock.calls.map((c) => c[0] as Call);

describe("portrait cost plan", () => {
  const models = { portrait: "flash-image", angle: "lite-image" };
  it("Economy: 1K, lite angles, mirrored right side, no prefetch, sharpen on zoom", () => {
    const p = portraitPlan("economy", models, {});
    expect(p).toMatchObject({ size: "1K", frontModel: "flash-image", angleModel: "lite-image", mirrorRight: true, prefetch: false, sharpenOnZoom: true, leanRefs: true });
    expect(rendersPerTurn(p)).toBe(4);
  });
  it("Best: 2K, the portrait model everywhere, rendered right side, prefetch", () => {
    const p = portraitPlan("best", models, {});
    expect(p).toMatchObject({ size: "2K", frontModel: "flash-image", angleModel: "flash-image", mirrorRight: false, prefetch: true, sharpenOnZoom: false });
    expect(rendersPerTurn(p)).toBe(6);
  });
  it("every default is overridable by env", () => {
    expect(portraitQuality(undefined, {})).toBe("economy");
    expect(portraitQuality(undefined, { ATELIER_PORTRAIT_QUALITY: "best" })).toBe("best");
    expect(portraitQuality("economy", { ATELIER_PORTRAIT_QUALITY: "best" })).toBe("economy");
    const p = portraitPlan("economy", models, { ATELIER_PORTRAIT_SIZE: "2K", ATELIER_PORTRAIT_MIRROR: "0", ATELIER_PORTRAIT_PREFETCH: "1", ATELIER_PORTRAIT_LEAN_REFS: "0" });
    expect(p).toMatchObject({ size: "2K", mirrorRight: false, prefetch: true, sharpenOnZoom: false, leanRefs: false });
  });
  it("estimates what a look costs at each quality (list prices)", () => {
    const economy = lookCost(portraitPlan("economy", { portrait: "gemini-3.1-flash-image", angle: "gemini-3.1-flash-lite-image" }, {}));
    const best = lookCost(portraitPlan("best", { portrait: "gemini-3.1-flash-image", angle: "gemini-3.1-flash-lite-image" }, {}));
    expect(economy.perLook).toEqual({ look: 1, fullTurn: 4 });
    expect(economy.costUsd.look).toBeCloseTo(0.067, 3);
    expect(economy.costUsd.fullTurn).toBeCloseTo(0.067 + 3 * 0.034 + 2 * 0.0005, 3);
    expect(best.perLook).toEqual({ look: 3, fullTurn: 6 });
    expect(best.costUsd.fullTurn).toBeCloseTo(6 * 0.1 + 4 * 0.0005, 3);
  });
});

describe("mirrorImage", () => {
  it("is a horizontal flip", async () => {
    // 2x1: red on the left, blue on the right.
    const src = await sharp(Buffer.from([255, 0, 0, 0, 0, 255]), { raw: { width: 2, height: 1, channels: 3 } }).png().toBuffer();
    const out = await mirrorImage(src, "image/png");
    expect(out.mediaType).toBe("image/png");
    const px = await sharp(out.data).raw().toBuffer();
    expect([...px.subarray(0, 3)]).toEqual([0, 0, 255]);
    expect([...px.subarray(3, 6)]).toEqual([255, 0, 0]);
  });
});

describe("portrait renders: calls per look", () => {
  let db: ReturnType<typeof makeTestDb>;
  let deps: PortraitDeps;
  let files: Map<string, Buffer>;
  let orient: ReturnType<typeof vi.fn>;

  const setQuality = (q: "economy" | "best") =>
    db.update(schema.profiles).set({ settings: { portraitQuality: q, portraitRenders: true } }).where(eq(schema.profiles.userId, "u1")).run();

  beforeEach(() => {
    db = makeTestDb();
    files = new Map();
    db.insert(schema.profiles)
      .values({ userId: "u1", bodyPhotos: { front: "uploads/u1/profile/front.jpg", side: "uploads/u1/profile/side.jpg", back: "uploads/u1/profile/back.jpg" }, facePhotos: ["uploads/u1/profile/face.jpg", "uploads/u1/profile/face2.jpg"], settings: { portraitRenders: true } })
      .run();
    ai.generatePortrait.mockReset();
    let n = 0;
    ai.generatePortrait.mockImplementation(async () => ({ data: Buffer.from(`render-${n++}`), mediaType: "image/png", provider: "gemini" }));
    ai.portraitAvailable.mockImplementation(() => true);
    orient = vi.fn(async (d: Buffer) => d);
    deps = {
      db,
      loadImage: vi.fn(async (rel: string) => files.get(rel) ?? Buffer.from(`bytes:${rel}`)),
      prepare: vi.fn(async (b: Buffer) => ({ data: b.toString("base64"), mediaType: "image/jpeg" as const })),
      saveRender: vi.fn(async (u: string, key: string, data: Buffer) => {
        const p = `uploads/${u}/portrait/${key.slice(0, 12).replace(/[^a-z0-9]/gi, "")}-${files.size}.png`;
        files.set(p, data);
        return p;
      }),
      exists: vi.fn(async (rel: string) => files.has(rel)),
      now: () => new Date(2026, 10, 30, 9).getTime(),
      limit: 40,
      model: "flash-image",
      angleModel: "lite-image",
      orient: orient as PortraitDeps["orient"],
      // A stand-in flip: reverse the bytes (the real one is sharp's flop, tested above).
      mirror: vi.fn(async (d: Buffer, t: string) => ({ data: Buffer.from([...d].reverse()), mediaType: t })),
    };
  });

  const turn = async (itemIds: string[] | null) => {
    const out: Partial<Record<Angle, string>> = {};
    for (const a of ANGLES) out[a] = (await renderPortrait(deps, "u1", { itemIds, angle: a })).imagePath;
    return out as Record<Angle, string>;
  };

  it("Economy full turn: 4 image calls (front, three-quarter left, left side, back), 2 facing checks, right side mirrored", async () => {
    const frames = await turn(null);
    const c = calls();
    expect(c).toHaveLength(4);
    expect(c.map((x) => x.imageSize)).toEqual(["1K", "1K", "1K", "1K"]);
    expect(c.map((x) => x.model)).toEqual(["flash-image", "lite-image", "lite-image", "lite-image"]);
    // Facing checks only on rendered side views, never on the mirrored ones.
    expect(orient.mock.calls.map((x) => x[2])).toEqual(["three-quarter-left", "side-left"]);
    // The right side is the left render, flipped.
    expect([...files.get(frames["side-right"])!].reverse()).toEqual([...files.get(frames["side-left"])!]);
    expect([...files.get(frames["three-quarter-right"])!].reverse()).toEqual([...files.get(frames["three-quarter-left"])!]);
    // Lean references for the lite model: front render + one body view + one face.
    expect(c[1].parts.filter((p) => p.type === "image")).toHaveLength(3);
    expect(c[3].parts.filter((p) => p.type === "image")).toHaveLength(2); // back: no face
    // Mirrored frames don't count towards the daily cap.
    expect((await portraitStatus(deps, "u1", null)).usage.used).toBe(4);
  });

  it("Best full turn: 6 image calls at 2K on the portrait model, 4 facing checks", async () => {
    setQuality("best");
    await turn(null);
    const c = calls();
    expect(c).toHaveLength(6);
    expect(new Set(c.map((x) => x.imageSize))).toEqual(new Set(["2K"]));
    expect(new Set(c.map((x) => x.model))).toEqual(new Set(["flash-image"]));
    expect(orient).toHaveBeenCalledTimes(4);
    // Every reference photo goes along (front render, side, back, faces).
    expect(c[1].parts.filter((p) => p.type === "image").length).toBeGreaterThan(3);
  });

  it("cache hits cost 0 calls: a second full turn and a client retry make nothing", async () => {
    const first = await turn(null);
    const before = calls().length;
    const again = await turn(null);
    expect(calls().length).toBe(before);
    expect(again).toEqual(first);
    const r = await renderPortrait(deps, "u1", { itemIds: null, angle: "side-right" });
    expect(r.cached).toBe(true);
    expect(calls().length).toBe(before);
  });

  it("open Today, switch looks 3 times, never turn: at most 3 front renders, 0 on revisit", async () => {
    const looks = [0, 1, 2].map(() => [addItem(db, "u1", { categoryGroup: "top" }), addItem(db, "u1", { categoryGroup: "bottom" })]);
    for (const ids of looks) await renderPortrait(deps, "u1", { itemIds: ids, angle: "front" });
    expect(calls()).toHaveLength(3);
    expect(calls().every((c) => c.imageSize === "1K")).toBe(true);
    // Back to look 1, 2, 3 (and the status checks the viewer makes): nothing new.
    for (const ids of looks) {
      await portraitStatus(deps, "u1", ids);
      expect((await renderPortrait(deps, "u1", { itemIds: [...ids].reverse(), angle: "front" })).cached).toBe(true);
    }
    expect(calls()).toHaveLength(3);
  });

  it("2K on demand: one call re-makes just that frame from itself, cached separately; Best never sharpens", async () => {
    const front = await renderPortrait(deps, "u1", { itemIds: null, angle: "front" });
    const sharp = await renderPortrait(deps, "u1", { itemIds: null, angle: "front", size: "2K" });
    expect(sharp).toMatchObject({ sharp: true, cached: false });
    expect(sharp.imagePath).not.toBe(front.imagePath);
    const c = calls();
    expect(c).toHaveLength(2);
    expect(c[1]).toMatchObject({ imageSize: "2K", task: "portrait-sharpen", model: "flash-image" });
    expect(c[1].parts.filter((p) => p.type === "image").map((p) => Buffer.from(p.data!, "base64").toString())).toEqual(["render-0"]);
    const status = await portraitStatus(deps, "u1", null);
    expect(status.angles.front).toBe(front.imagePath);
    expect(status.sharp.front).toBe(sharp.imagePath);
    expect((await renderPortrait(deps, "u1", { itemIds: null, angle: "front", size: "2K" })).cached).toBe(true);
    expect(calls()).toHaveLength(2);

    // A mirrored angle sharpens its left twin (one call) and flips it.
    await renderPortrait(deps, "u1", { itemIds: null, angle: "side-left" });
    const right = await renderPortrait(deps, "u1", { itemIds: null, angle: "side-right", size: "2K" });
    expect(calls()).toHaveLength(4);
    expect(calls()[3]).toMatchObject({ task: "portrait-sharpen", model: "lite-image" });
    const leftSharp = (await portraitStatus(deps, "u1", null)).sharp["side-left"]!;
    expect([...files.get(right.imagePath)!].reverse()).toEqual([...files.get(leftSharp)!]);

    setQuality("best");
    await renderPortrait(deps, "u1", { itemIds: null, angle: "front", size: "2K" });
    expect(calls().at(-1)).toMatchObject({ imageSize: "2K", task: "portrait" });
  });

  it("coalesces concurrent requests for the same frame into one call", async () => {
    let release!: () => void;
    ai.generatePortrait.mockImplementationOnce(() => new Promise((res) => (release = () => res({ data: Buffer.from("x"), mediaType: "image/png", provider: "gemini" }))));
    const a = renderPortrait(deps, "u1", { itemIds: null, angle: "front" });
    const b = renderPortrait(deps, "u1", { itemIds: null, angle: "front" });
    await vi.waitFor(() => expect(ai.generatePortrait).toHaveBeenCalled());
    const c = renderPortrait(deps, "u1", { itemIds: null, angle: "three-quarter-left" });
    release();
    const [ra, rb, rc] = await Promise.all([a, b, c]);
    expect(ra.imagePath).toBe(rb.imagePath);
    expect(rb.cached).toBe(true);
    expect(rc.angle).toBe("three-quarter-left");
    expect(calls()).toHaveLength(2); // one front, one three-quarter
  });

  it("a failed render costs nothing and caches nothing; the retry renders", async () => {
    ai.generatePortrait.mockRejectedValueOnce(new ai.AiResponseError("refused", "gemini"));
    await expect(renderPortrait(deps, "u1", { itemIds: null, angle: "front" })).rejects.toMatchObject({ code: "failed" });
    expect(db.select().from(schema.portraits).all()).toHaveLength(0);
    expect((await renderPortrait(deps, "u1", { itemIds: null, angle: "front" })).cached).toBe(false);
  });

  it("without a mirror function the right side renders (Economy still 1K and lite)", async () => {
    deps.mirror = undefined;
    await turn(null);
    expect(calls()).toHaveLength(6);
  });
});
