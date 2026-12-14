import { describe, expect, it } from "vitest";
import { computeInsights, costPerWear, findDuplicates, type InsightItem } from "./insights-core";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 28);
const R = { base: "CAD", rates: { INR: 60 } };

const it_ = (id: string, o: Partial<InsightItem> = {}): InsightItem => ({
  id, name: id, category: "shirt", categoryGroup: "top", colors: [{ name: "white", hex: "#F5F5F5" }], status: "owned",
  price: null, currency: null, wearCount: 0, wornAt: null, purchasedAt: null, createdAt: NOW - 400 * DAY, formality: 3, occasions: [], ...o,
});

const ITEMS: InsightItem[] = [
  it_("cheap-often", { price: 600, currency: "INR", wearCount: 60, wornAt: NOW - 2 * DAY, category: "t-shirt", colors: [{ name: "black", hex: "#111111" }] }), // ₹10/wear = CA$0.17
  it_("coat", { price: 300, currency: "CAD", wearCount: 30, wornAt: NOW - 10 * DAY, category: "coat", categoryGroup: "outerwear", colors: [{ name: "camel", hex: "#B08454" }] }), // CA$10/wear
  it_("never", { price: 120, currency: "CAD", category: "blazer", categoryGroup: "outerwear", colors: [{ name: "navy", hex: "#1F2A44" }] }), // never worn, sellable
  it_("never-cheap", { price: 900, currency: "INR", category: "polo", colors: [{ name: "red", hex: "#9E1B24" }] }), // never worn, donate
  it_("new", { price: 5000, currency: "INR", createdAt: NOW - 5 * DAY, category: "kurta", categoryGroup: "ethnic_top", colors: [{ name: "green", hex: "#2F6B3B" }] }), // grace period
  it_("dormant", { price: 2000, currency: "INR", wearCount: 4, wornAt: NOW - 200 * DAY, category: "chinos", categoryGroup: "bottom", colors: [{ name: "beige", hex: "#CFB58F" }] }),
  it_("festive", { price: 20000, currency: "INR", wearCount: 1, wornAt: NOW - 300 * DAY, formality: 5, category: "sherwani", categoryGroup: "ethnic_top", colors: [{ name: "gold", hex: "#B08D57" }] }),
  it_("dupe-a", { wearCount: 12, wornAt: NOW - 3 * DAY }),
  it_("dupe-b", { wearCount: 2, wornAt: NOW - 20 * DAY }),
  it_("wish", { status: "wishlist", price: 99999, currency: "INR" }),
];

describe("costPerWear", () => {
  it("divides by max(1, wears)", () => {
    expect(costPerWear({ price: 100, wearCount: 0 })).toBe(100);
    expect(costPerWear({ price: 100, wearCount: 4 })).toBe(25);
    expect(costPerWear({ price: null, wearCount: 4 })).toBeNull();
  });
});

describe("computeInsights", () => {
  const ins = computeInsights({ items: ITEMS, now: NOW, rates: R, homeCurrency: "CAD" });

  it("ranks best value across currencies (worn items only)", () => {
    expect(ins.costPerWear.best.map((r) => r.id)).toEqual(["cheap-often", "dormant", "coat", "festive"]);
    expect(ins.costPerWear.best[0].cpw).toBe(10);
    expect(ins.costPerWear.best[0].currency).toBe("INR");
  });
  it("ranks worst value excluding the best list", () => {
    expect(ins.costPerWear.worst.map((r) => r.id)).toEqual(["never", "new", "never-cheap"]);
  });
  it("finds never-worn (after a grace period) and dormant pieces", () => {
    expect(ins.neverWorn.sort()).toEqual(["never", "never-cheap"]);
    expect(ins.dormant.sort()).toEqual(["dormant", "festive"]);
  });
  it("finds duplicates and keeps the most worn", () => {
    expect(ins.duplicates).toHaveLength(1);
    expect(ins.duplicates[0]).toMatchObject({ ids: ["dupe-a", "dupe-b"], keepId: "dupe-a" });
  });
  it("suggests sell / donate / keep with reasons", () => {
    const by = Object.fromEntries(ins.declutter.map((d) => [d.id, d]));
    expect(by.never.action).toBe("sell");
    expect(by["never-cheap"].action).toBe("donate");
    expect(by.festive.action).toBe("keep");
    expect(by.festive.reasons.join(" ")).toMatch(/Occasion pieces/);
    expect(by.dormant.reasons[0]).toMatch(/Not worn in 200 days/);
    expect(by["dupe-b"].reasons[0]).toMatch(/One of 2 white shirts/);
    expect(by["dupe-a"]).toBeUndefined();
    expect(by.wish).toBeUndefined();
    expect(ins.declutter[0].action).toBe("sell");
  });
  it("sums wardrobe value per currency and in home currency (owned only)", () => {
    expect(ins.valueByCurrency).toEqual([
      { currency: "CAD", total: 420, count: 2 },
      { currency: "INR", total: 28500, count: 5 },
    ]);
    expect(ins.valueHome).toBeCloseTo(420 + 28500 / 60);
    expect(ins.ownedCount).toBe(9);
  });
});

describe("findDuplicates", () => {
  it("ignores accessories/jewellery and different colour families", () => {
    const d = findDuplicates([
      it_("r1", { categoryGroup: "jewellery", category: "ring" }),
      it_("r2", { categoryGroup: "jewellery", category: "ring" }),
      it_("s1"),
      it_("s2", { colors: [{ name: "navy", hex: "#1F2A44" }] }),
    ]);
    expect(d).toEqual([]);
  });
});
