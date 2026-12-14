import { describe, expect, it } from "vitest";
import { EXTRA_SITES, extraMatch, extraPriceCap, extraSearch, rankExtras } from "./extras-core";
import type { PickCandidate } from "./rank";

const cand = (name: string, price: number, extra: Partial<PickCandidate> = {}): PickCandidate => ({
  url: `https://shop.example/${encodeURIComponent(name)}`, name, brand: null, image: null, price, mrp: null, currency: "INR", priceVerified: true,
  categoryGroup: "accessory", category: "fragrance", colors: [], formality: 3, warmth: 3, occasions: [], ...extra,
});

describe("fragrance and caps sections", () => {
  it("matches perfumes but not deodorants, mists or testers", () => {
    expect(extraMatch("fragrance", "Oud Wood Eau de Parfum 100ml")).toBe(true);
    expect(extraMatch("fragrance", "CEO Man Perfume")).toBe(true);
    expect(extraMatch("fragrance", "Fresh Deodorant Body Spray")).toBe(false);
    expect(extraMatch("fragrance", "Perfume Discovery Set")).toBe(false);
    expect(extraMatch("fragrance", "Linen Shirt")).toBe(false);
  });
  it("matches caps but not capsule collections or cap-sleeve tees", () => {
    expect(extraMatch("caps", "Washed Black Baseball Cap")).toBe(true);
    expect(extraMatch("caps", "Olive Trucker Snapback")).toBe(true);
    expect(extraMatch("caps", "Bucket Hat - Sand")).toBe(true);
    expect(extraMatch("caps", "Capsule Collection Tee")).toBe(false);
    expect(extraMatch("caps", "Cap Sleeve Top")).toBe(false);
    expect(extraMatch("caps", "Balaclava // Camo caps")).toBe(false);
  });
  it("caps the price at the kind's ceiling or the remaining budget, whichever is lower", () => {
    expect(extraPriceCap("fragrance", "INR", null)).toBe(3000);
    expect(extraPriceCap("fragrance", "INR", 1800)).toBe(1800);
    expect(extraPriceCap("caps", "INR", 9000)).toBe(1500);
    expect(extraPriceCap("caps", "INR", -200)).toBe(1500); // over budget: still show affordable ones at the usual ceiling
    expect(extraPriceCap("caps", "CAD", null)).toBe(50);
  });
  it("ranks only picks under the cap, skips women's scents for a men's Shop, and explains the price", () => {
    const r = rankExtras(
      [cand("Noir Eau de Parfum for Men", 1299, { popularity: 0.95 }), cand("Rose Eau de Parfum for Her", 999, { popularity: 1 }), cand("Luxury Oud Parfum", 6500), cand("Citrus EDT", 799, { mrp: 1199, popularity: 0.4 })],
      { kind: "fragrance", cap: 3000, currency: "INR", frame: "masculine", suit: [], dismissed: new Set() },
    );
    expect(r.map((p) => p.name)).toEqual(["Noir Eau de Parfum for Men", "Citrus EDT"]);
    expect(r[0].reason).toMatch(/under your ₹3,000 limit for fragrance/);
    expect(r[0].reason).toMatch(/best seller/);
    expect(r[1].discountPct).toBe(33);
  });
  it("prefers caps in colours the wardrobe uses", () => {
    const r = rankExtras([cand("Neon Pink Cap", 899, { category: "cap" }), cand("Navy Baseball Cap", 899, { category: "cap" })], { kind: "caps", cap: 1500, currency: "INR", frame: "masculine", suit: ["navy"], dismissed: new Set() });
    expect(r[0].name).toBe("Navy Baseball Cap");
    expect(r[0].reason).toMatch(/colour you wear/);
  });
  it("has starter shops for both currencies and searches with the cap", () => {
    expect(EXTRA_SITES.INR.fragrance.length).toBeGreaterThan(1);
    expect(EXTRA_SITES.INR.caps.length).toBeGreaterThan(1);
    const s = extraSearch("caps", { domain: "urbanmonkey.com", storeName: "Urban Monkey", currency: "INR", cap: 1500, frame: "masculine" });
    expect(s.queries[0]).toBe("men's cap under ₹1,500");
    expect(s.prompt).toMatch(/urbanmonkey\.com/);
  });
});

describe("perfume encyclopedias are not shops", () => {
  it("knows Fragrantica and friends", async () => {
    const { isReferenceSite, referenceNote } = await import("./extras-core");
    expect(isReferenceSite("fragrantica.com")).toBe(true);
    expect(isReferenceSite("www.fragrantica.com")).toBe(true);
    expect(isReferenceSite("parfumo.com")).toBe(true);
    expect(isReferenceSite("bellavitaorganic.com")).toBe(false);
    expect(referenceNote("Fragrantica")).toMatch(/not a shop/);
  });
});

describe("shops that don't sell in India", () => {
  it("flags US-only sites for an INR budget only", async () => {
    const { notSoldIn } = await import("./extras-core");
    expect(notSoldIn("sephora.com", "INR")).toBe(true);
    expect(notSoldIn("sephora.com", "CAD")).toBe(false);
    expect(notSoldIn("nykaa.com", "INR")).toBe(false);
  });
});

describe("fragrance & caps limits from settings", () => {
  it("uses your own per-item limit, the monthly perfume budget left, else the usual ceiling", async () => {
    const { extraLimit } = await import("./extras-core");
    expect(extraLimit("fragrance", "INR", { perItem: null, remainingOverall: null, fragranceLeft: null })).toBe(3000);
    expect(extraLimit("fragrance", "INR", { perItem: 2000, remainingOverall: 500, fragranceLeft: null })).toBe(2000); // your own limit wins over the overall budget
    expect(extraLimit("fragrance", "INR", { perItem: 2000, remainingOverall: null, fragranceLeft: 1200 })).toBe(1200); // never more than the month's perfume budget left
    expect(extraLimit("fragrance", "INR", { perItem: null, remainingOverall: null, fragranceLeft: -300 })).toBe(0); // spent
    expect(extraLimit("caps", "INR", { perItem: 900, remainingOverall: null, fragranceLeft: 100 })).toBe(900); // the perfume budget doesn't touch caps
    expect(extraLimit("caps", "INR", { perItem: null, remainingOverall: 800, fragranceLeft: null })).toBe(800);
  });
});
