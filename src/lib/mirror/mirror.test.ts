import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { makeTestDb, addItem } from "../tryon/test-db";
import { CritiqueSchema, normaliseCritique, type RawCritique } from "./schema";
import { buildMirrorPrompt, describeWeather } from "./prompt";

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
  return { AiUnavailableError, AiResponseError, AiRequestError, generateObject: vi.fn() };
});
vi.mock("@/lib/ai/provider", () => ai);

import { runMirrorCheck, type MirrorDeps } from "./service";
import { sanitizeSelfie } from "./sanitize";

const raw = (over: Partial<RawCritique> = {}): RawCritique => ({
  verdict: "  Sharp and   right for the office. ",
  score: 7.6,
  works: ["The navy and camel pair well.", "", "Trouser break is clean."],
  fixes: [{ suggestion: "Swap the sneakers for the tan loafers", why: "Lifts the formality.", itemIds: ["loafers", "made-up-id", "loafers"] }],
  fit: ["Sleeves end at the wrist bone — good."],
  grooming: ["A steel watch would finish it."],
  ...over,
});

describe("normaliseCritique", () => {
  it("clamps score, trims text, drops invented ids", () => {
    const c = normaliseCritique(raw(), ["loafers"]);
    expect(c.score).toBe(8);
    expect(c.verdict).toBe("Sharp and right for the office.");
    expect(c.works).toEqual(["The navy and camel pair well.", "Trouser break is clean."]);
    expect(c.fixes[0].itemIds).toEqual(["loafers"]);
  });
  it("handles out-of-range and empty values", () => {
    expect(normaliseCritique(raw({ score: 42 }), []).score).toBe(10);
    expect(normaliseCritique(raw({ score: -3 }), []).score).toBe(1);
    expect(normaliseCritique(raw({ score: Number.NaN }), []).score).toBe(5);
    const c = normaliseCritique(raw({ verdict: "", fixes: [{ suggestion: " ", why: "x", itemIds: [] }], works: Array(9).fill("ok") }), []);
    expect(c.verdict.length).toBeGreaterThan(0);
    expect(c.verdict).not.toMatch(/[—–]/);
    expect(normaliseCritique(raw(), []).fit).toEqual(["Sleeves end at the wrist bone, good."]);
    expect(c.fixes).toEqual([]);
    expect(c.works).toHaveLength(4);
  });
  it("schema rejects malformed answers", () => {
    expect(CritiqueSchema.safeParse({ verdict: "x" }).success).toBe(false);
    expect(CritiqueSchema.safeParse(raw()).success).toBe(true);
  });
});

describe("buildMirrorPrompt", () => {
  it("includes occasion, weather, look and candidates (minus look pieces)", () => {
    const shirt = { id: "s1", name: "White oxford", categoryGroup: "top" as const, category: "shirt", colors: [{ name: "white", hex: "#fff" }] };
    const loafers = { id: "l1", name: "Tan loafers", categoryGroup: "footwear" as const, category: "loafers", colors: [] };
    const p = buildMirrorPrompt({
      look: [shirt],
      candidates: [shirt, loafers],
      occasion: "Office",
      weather: { tempC: 12.4, feelsLikeC: 10, minC: 8, maxC: 15, precipitationProb: 40, code: 3, isDay: true, windKph: 9 },
    });
    expect(p).toContain("Occasion: Office");
    expect(p).toContain("12°C");
    expect(p).toContain("- s1 · White oxford (top/shirt, white)");
    expect(p.split("Wardrobe candidates")[1]).toContain("l1");
    expect(p.split("Wardrobe candidates")[1]).not.toContain("s1");
    expect(describeWeather(null)).toBe("unknown");
  });
});

describe("runMirrorCheck", () => {
  let db: ReturnType<typeof makeTestDb>;
  let deps: MirrorDeps;
  beforeEach(() => {
    db = makeTestDb();
    ai.generateObject.mockReset();
    deps = {
      db,
      sanitize: vi.fn(async (b: Buffer) => Buffer.from(`clean:${b.toString()}`)),
      saveToHistory: vi.fn(async () => "uploads/u1/mirror/x.jpg"),
    };
  });

  it("sends a sanitised photo + context and returns referenced candidates; no storage by default", async () => {
    const top = addItem(db, "u1", { categoryGroup: "top", name: "Tee" });
    const loafers = addItem(db, "u1", { categoryGroup: "footwear", name: "Tan loafers", cutoutImage: "uploads/u1/l.png" });
    addItem(db, "u2", { id: "theirs", categoryGroup: "footwear" });
    ai.generateObject.mockResolvedValue(raw({ fixes: [{ suggestion: "Wear the loafers", why: "Smarter.", itemIds: [loafers, "theirs"] }] }));

    const r = await runMirrorCheck(deps, "u1", { photo: Buffer.from("selfie"), itemIds: [top], occasion: "Office" });
    const opts = ai.generateObject.mock.calls[0][0];
    expect(opts.task).toBe("critique");
    expect(opts.schema).toBe(CritiqueSchema);
    expect(opts.parts[0].text).toContain("Tee");
    expect(Buffer.from(opts.parts[1].data, "base64").toString()).toBe("clean:selfie");
    expect(r.critique.fixes[0].itemIds).toEqual([loafers]);
    expect(r.candidates).toEqual([expect.objectContaining({ id: loafers, imagePath: "uploads/u1/l.png" })]);
    expect(r.savedPath).toBeNull();
    expect(deps.saveToHistory).not.toHaveBeenCalled();
  });

  it("stores only when asked", async () => {
    ai.generateObject.mockResolvedValue(raw());
    const r = await runMirrorCheck(deps, "u1", { photo: Buffer.from("s"), itemIds: [], save: true });
    expect(r.savedPath).toBe("uploads/u1/mirror/x.jpg");
  });

  it("maps no-provider, garbled and unreadable photos", async () => {
    ai.generateObject.mockRejectedValueOnce(new ai.AiUnavailableError());
    await expect(runMirrorCheck(deps, "u1", { photo: Buffer.from("s"), itemIds: [] })).rejects.toMatchObject({ code: "no-provider", status: 503 });
    ai.generateObject.mockResolvedValueOnce({ verdict: 3 });
    await expect(runMirrorCheck(deps, "u1", { photo: Buffer.from("s"), itemIds: [] })).rejects.toMatchObject({ code: "failed" });
    deps.sanitize = async () => {
      throw new Error("bad");
    };
    await expect(runMirrorCheck(deps, "u1", { photo: Buffer.from("s"), itemIds: [] })).rejects.toMatchObject({ code: "bad-photo" });
  });
});

describe("sanitizeSelfie", () => {
  it("strips EXIF and keeps a JPEG", async () => {
    const withExif = await sharp({ create: { width: 40, height: 60, channels: 3, background: "#c33" } })
      .jpeg()
      .withMetadata({ exif: { IFD0: { Copyright: "secret", Artist: "someone" } } })
      .toBuffer();
    expect((await sharp(withExif).metadata()).exif).toBeDefined();
    const out = await sanitizeSelfie(withExif);
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.exif).toBeUndefined();
    expect(meta.width).toBe(40);
  });
});
