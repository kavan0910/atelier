import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "../db/schema";
import type { CategoryGroup } from "../db/schema";
import { InFlight, dailyLimit, garmentDescription, orderLayers, startOfDay, tryOnCacheKey } from "./core";
import { makeTestDb, addItem } from "./test-db";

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
    resolveImageProvider: vi.fn((p?: string): string | null => (p ? "gemini" : "gemini")),
  };
});
vi.mock("@/lib/ai/provider", () => ai);

import { NO_PHOTO_MESSAGE, NO_PROVIDER_MESSAGE, TryOnError, inFlight, runTryOn, tryOnStatus, type TryOnDeps } from "./service";
import { TRYON_RENDERS_OFF } from "../ai/renders";

describe("tryOnCacheKey", () => {
  const photo = new Uint8Array([1, 2, 3, 4]);
  it("is deterministic and order-insensitive", () => {
    expect(tryOnCacheKey(photo, ["b", "a", "c"], "gemini")).toBe(tryOnCacheKey(photo, ["c", "a", "b"], "gemini"));
    expect(tryOnCacheKey(photo, ["a", "a", "b"], "gemini")).toBe(tryOnCacheKey(photo, ["b", "a"], "gemini"));
    expect(tryOnCacheKey(photo, ["a"], "gemini")).toMatch(/^[0-9a-f]{64}$/);
  });
  it("changes with photo, items or provider", () => {
    const k = tryOnCacheKey(photo, ["a", "b"], "gemini");
    expect(tryOnCacheKey(new Uint8Array([1, 2, 3, 5]), ["a", "b"], "gemini")).not.toBe(k);
    expect(tryOnCacheKey(photo, ["a", "b", "c"], "gemini")).not.toBe(k);
    expect(tryOnCacheKey(photo, ["a", "b"], "fashn")).not.toBe(k);
    // no ambiguity between id list and provider boundaries
    expect(tryOnCacheKey(photo, ["a,b"], "x")).not.toBe(tryOnCacheKey(photo, ["a", "b"], "x"));
  });
});

describe("orderLayers", () => {
  const it_ = (categoryGroup: CategoryGroup, id: string) => ({ categoryGroup, id });
  it("orders base → outer, stable within a rank", () => {
    const out = orderLayers([it_("footwear", "shoe"), it_("outerwear", "coat"), it_("bottom", "jeans"), it_("top", "tee"), it_("top", "shirt"), it_("watch", "w")]);
    expect(out.map((x) => x.id)).toEqual(["tee", "shirt", "jeans", "coat", "shoe", "w"]);
  });
  it("puts drapes over ethnic tops and under outerwear", () => {
    const out = orderLayers([it_("outerwear", "shawl"), it_("drape", "dupatta"), it_("ethnic_top", "kurta"), it_("ethnic_bottom", "churidar")]);
    expect(out.map((x) => x.id)).toEqual(["churidar", "kurta", "dupatta", "shawl"]);
  });
  it("drops jewellery, watches and accessories first when over the cap", () => {
    const items = [it_("top", "t"), it_("bottom", "b"), it_("outerwear", "o"), it_("footwear", "f"), it_("jewellery", "j"), it_("watch", "w"), it_("bag", "g"), it_("accessory", "a")];
    expect(orderLayers(items, 5).map((x) => x.id)).toEqual(["t", "b", "o", "f", "g"]);
    expect(orderLayers(items, 3).map((x) => x.id)).toEqual(["t", "b", "o"]);
  });
});

describe("helpers", () => {
  it("dailyLimit honours env and falls back", () => {
    expect(dailyLimit({})).toBe(40);
    expect(dailyLimit({ ATELIER_RENDER_DAILY_LIMIT: "6" })).toBe(6);
    expect(dailyLimit({ TRYON_DAILY_LIMIT: "3" })).toBe(3);
    expect(dailyLimit({ ATELIER_RENDER_DAILY_LIMIT: "6", TRYON_DAILY_LIMIT: "3" })).toBe(6);
    expect(dailyLimit({ TRYON_DAILY_LIMIT: "nope" })).toBe(40);
  });
  it("startOfDay is local midnight", () => {
    const t = new Date(2026, 10, 28, 15, 30).getTime();
    expect(startOfDay(t)).toBe(new Date(2026, 10, 28).getTime());
  });
  it("InFlight guards per key", () => {
    const f = new InFlight();
    expect(f.tryAcquire("u")).toBe(true);
    expect(f.tryAcquire("u")).toBe(false);
    expect(f.tryAcquire("v")).toBe(true);
    f.release("u");
    expect(f.tryAcquire("u")).toBe(true);
  });
  it("garmentDescription", () => {
    expect(garmentDescription({ name: "Oxford shirt", category: "shirt", colors: [{ name: "white" }], pattern: "solid" })).toBe("white Oxford shirt");
    expect(garmentDescription({ name: "", category: "kurta", colors: [{ name: "ivory" }, { name: "gold" }], pattern: "chikankari" })).toBe("ivory and gold chikankari kurta");
  });
});

describe("runTryOn", () => {
  let db: ReturnType<typeof makeTestDb>;
  let deps: TryOnDeps;
  let saved: string[];
  let clock: number;

  beforeEach(() => {
    db = makeTestDb();
    saved = [];
    clock = new Date(2026, 10, 28, 9).getTime();
    db.insert(schema.profiles).values({ userId: "u1", bodyPhotos: { front: "uploads/u1/profile/front.jpg" }, settings: { portraitRenders: true } }).run();
    ai.generateTryOn.mockReset();
    ai.generateTryOn.mockImplementation(async () => ({ data: Buffer.from("png-bytes"), mediaType: "image/png", provider: "gemini" }));
    ai.resolveImageProvider.mockReset();
    ai.resolveImageProvider.mockImplementation(() => "gemini");
    deps = {
      db,
      loadImage: vi.fn(async (rel: string) => Buffer.from(`bytes:${rel}`)),
      prepare: vi.fn(async (b: Buffer) => ({ data: b.toString("base64"), mediaType: "image/jpeg" as const })),
      saveRender: vi.fn(async (u: string, key: string) => {
        const p = `uploads/${u}/tryon/${key.slice(0, 8)}-${saved.length}.png`;
        saved.push(p);
        return p;
      }),
      exists: vi.fn(async (rel: string) => saved.includes(rel)),
      now: () => clock,
      limit: 2,
    };
  });

  const look = () => [
    addItem(db, "u1", { categoryGroup: "footwear", cutoutImage: "uploads/u1/shoe-cutout.png" }),
    addItem(db, "u1", { categoryGroup: "top", name: "Tee" }),
    addItem(db, "u1", { categoryGroup: "bottom", originalImage: "/demo/wardrobe/indigo-jeans.svg" }),
  ];

  it("renders, sends layers base→outer with cutouts preferred, and caches", async () => {
    const ids = look();
    const r = await runTryOn(deps, "u1", { itemIds: ids });
    expect(r.cached).toBe(false);
    expect(r.usage).toEqual({ used: 1, limit: 2, remaining: 1 });
    const call = ai.generateTryOn.mock.calls[0][0];
    expect(call.prefer).toBe("gemini");
    expect(call.garments.map((g: { categoryGroup: string }) => g.categoryGroup)).toEqual(["top", "bottom", "footwear"]);
    expect(Buffer.from(call.garments[2].image.data, "base64").toString()).toBe("bytes:uploads/u1/shoe-cutout.png");
    expect(Buffer.from(call.person.data, "base64").toString()).toBe("bytes:uploads/u1/profile/front.jpg");

    const again = await runTryOn(deps, "u1", { itemIds: [...ids].reverse() });
    expect(again.cached).toBe(true);
    expect(again.imagePath).toBe(r.imagePath);
    expect(ai.generateTryOn).toHaveBeenCalledTimes(1);
    expect(again.usage.used).toBe(1);
  });

  it("regenerate bypasses the cache, counts against the cap and keeps history", async () => {
    const ids = look();
    const first = await runTryOn(deps, "u1", { itemIds: ids });
    const second = await runTryOn(deps, "u1", { itemIds: ids, regenerate: true });
    expect(second.cached).toBe(false);
    expect(second.imagePath).not.toBe(first.imagePath);
    expect(second.usage.used).toBe(2);
    expect(db.select().from(schema.tryOnCache).all()).toHaveLength(2);
    // canonical key now points at the new render
    expect((await runTryOn(deps, "u1", { itemIds: ids })).imagePath).toBe(second.imagePath);
  });

  it("enforces the daily cap and resets the next day", async () => {
    const a = look(), b = look(), c = look();
    await runTryOn(deps, "u1", { itemIds: a });
    await runTryOn(deps, "u1", { itemIds: b });
    await expect(runTryOn(deps, "u1", { itemIds: c })).rejects.toMatchObject({ code: "cap", status: 429 });
    // cached renders are still free at the cap
    expect((await runTryOn(deps, "u1", { itemIds: a })).cached).toBe(true);
    clock += 24 * 3600 * 1000;
    expect((await runTryOn(deps, "u1", { itemIds: c })).usage.used).toBe(1);
  });

  it("counts successful photo clean-ups against the same daily cap", async () => {
    const row = (ok: boolean, task = "cleanup") => ({ userId: "u1", provider: "gemini", task, model: "m", kind: "image" as const, ok, createdAt: clock });
    db.insert(schema.aiUsage).values([row(true), row(false), row(true, "tagger")]).run();
    expect(tryOnStatus(deps, "u1").usage.used).toBe(1); // the failed clean-up and the text call don't count
    await runTryOn(deps, "u1", { itemIds: look() });
    await expect(runTryOn(deps, "u1", { itemIds: look() })).rejects.toMatchObject({ code: "cap" });
  });

  it("asks for a front photo when missing", async () => {
    db.update(schema.profiles).set({ bodyPhotos: {} }).where(eq(schema.profiles.userId, "u1")).run();
    const err = await runTryOn(deps, "u1", { itemIds: look() }).catch((e) => e);
    expect(err).toBeInstanceOf(TryOnError);
    expect(err.code).toBe("no-photo");
    expect(err.message).toBe(NO_PHOTO_MESSAGE);
    expect(ai.generateTryOn).not.toHaveBeenCalled();
  });

  it("explains when no image provider is configured", async () => {
    ai.resolveImageProvider.mockImplementation(() => null);
    await expect(runTryOn(deps, "u1", { itemIds: look() })).rejects.toMatchObject({ code: "no-provider", message: NO_PROVIDER_MESSAGE });
    expect(tryOnStatus(deps, "u1").provider).toBeNull();
  });

  it("maps provider errors and does not count failures", async () => {
    ai.generateTryOn.mockRejectedValueOnce(new ai.AiUnavailableError("x"));
    await expect(runTryOn(deps, "u1", { itemIds: look() })).rejects.toMatchObject({ code: "no-provider" });
    ai.generateTryOn.mockRejectedValueOnce(new ai.AiResponseError("refused", "gemini"));
    await expect(runTryOn(deps, "u1", { itemIds: look() })).rejects.toMatchObject({ code: "failed", status: 502 });
    ai.generateTryOn.mockRejectedValueOnce(new ai.AiRequestError("429", "gemini", "rate_limit"));
    await expect(runTryOn(deps, "u1", { itemIds: look() })).rejects.toMatchObject({ code: "failed", status: 503 });
    expect(tryOnStatus(deps, "u1").usage.used).toBe(0);
    expect(inFlight.has("u1")).toBe(false);
  });

  it("new try-ons are off unless renders are turned on: a cached try-on is still served, nothing new is generated", async () => {
    const ids = look();
    const made = await runTryOn(deps, "u1", { itemIds: ids });
    const calls = ai.generateTryOn.mock.calls.length;
    db.update(schema.profiles).set({ settings: {} }).where(eq(schema.profiles.userId, "u1")).run();
    expect(tryOnStatus(deps, "u1").rendering).toBe(false);
    expect(await runTryOn(deps, "u1", { itemIds: ids })).toMatchObject({ imagePath: made.imagePath, cached: true });
    await expect(runTryOn(deps, "u1", { itemIds: ids, regenerate: true })).rejects.toMatchObject({ code: "off", status: 409, message: TRYON_RENDERS_OFF });
    await expect(runTryOn(deps, "u1", { itemIds: look() })).rejects.toMatchObject({ code: "off" });
    expect(ai.generateTryOn.mock.calls.length).toBe(calls);
    expect(inFlight.has("u1")).toBe(false);
  });

  it("honours the user's try-on provider preference", async () => {
    ai.resolveImageProvider.mockImplementation((p?: string) => (p === "fashn" ? "fashn" : "gemini"));
    db.update(schema.profiles).set({ settings: { tryOnProvider: "fashn", portraitRenders: true } }).where(eq(schema.profiles.userId, "u1")).run();
    await runTryOn(deps, "u1", { itemIds: look() });
    expect(ai.generateTryOn.mock.calls[0][0].prefer).toBe("fashn");
  });

  it("refuses a second concurrent render for the same user", async () => {
    let release!: () => void;
    ai.generateTryOn.mockImplementationOnce(() => new Promise((res) => (release = () => res({ data: Buffer.from("x"), mediaType: "image/png", provider: "gemini" }))));
    const first = runTryOn(deps, "u1", { itemIds: look() });
    await vi.waitFor(() => expect(ai.generateTryOn).toHaveBeenCalled());
    await expect(runTryOn(deps, "u1", { itemIds: look() })).rejects.toMatchObject({ code: "busy" });
    release();
    await first;
  });

  it("ignores other users' items", async () => {
    const theirs = addItem(db, "u2", { categoryGroup: "top" });
    await expect(runTryOn(deps, "u1", { itemIds: [theirs] })).rejects.toMatchObject({ code: "no-items" });
  });
});
