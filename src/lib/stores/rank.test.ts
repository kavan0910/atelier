import { describe, expect, it } from "vitest";
import type { StylistItem } from "@/lib/stylist/types";
import { parseIntent } from "./intent";
import { suitingColours } from "./query";
import { discountPct, diversify, goesWith, rankPicks, reasonLine, tasteWords, type PickCandidate, type RankContext } from "./rank";

const item = (id: string, v: Partial<StylistItem> & Pick<StylistItem, "categoryGroup" | "category">): StylistItem & { wearCount: number } => ({
  id,
  name: v.name ?? id,
  colors: [{ name: "white", hex: "#F5F3EE" }],
  warmth: 2,
  formality: 3,
  laundry: "clean",
  occasions: ["casual", "office"],
  wearCount: 0,
  ...v,
});

const owned = [
  item("t1", { categoryGroup: "top", category: "shirt", name: "White oxford shirt", formality: 3 }),
  item("t2", { categoryGroup: "top", category: "t-shirt", name: "Grey tee", colors: [{ name: "grey", hex: "#8D8D8D" }], formality: 2 }),
  item("b1", { categoryGroup: "bottom", category: "chinos", name: "Beige chinos", colors: [{ name: "beige", hex: "#CFB58F" }], formality: 3 }),
  item("b2", { categoryGroup: "bottom", category: "jeans", name: "Indigo jeans", colors: [{ name: "indigo", hex: "#22304D" }], formality: 2 }),
  item("f1", { categoryGroup: "footwear", category: "sneakers", name: "White sneakers", formality: 2 }),
  item("f2", { categoryGroup: "footwear", category: "loafers", name: "Tan loafers", colors: [{ name: "tan", hex: "#B5835A" }], formality: 3 }),
];

const cand = (over: Partial<PickCandidate>): PickCandidate => ({
  url: `https://www.myntra.com/${over.name ?? "x"}/1/buy`,
  name: "Navy overshirt",
  brand: "Roadster",
  image: null,
  price: 1499,
  mrp: 2499,
  currency: "INR",
  priceVerified: true,
  categoryGroup: "outerwear",
  category: "overshirt",
  colors: [{ name: "navy", hex: "#1F2A44" }],
  formality: 3,
  warmth: 2,
  occasions: ["casual", "office"],
  ...over,
});

const ctx = (over: Partial<RankContext> = {}): RankContext => ({
  owned,
  wishlist: [],
  suit: suitingColours("#F1D3C4", "#1A1410"), // cool, high contrast: navy, charcoal, white, burgundy …
  tasteProfile: "Prefers navy and relaxed cotton. Avoids neon and loud prints.",
  dismissed: [],
  remaining: () => 5000,
  ...over,
});

describe("rank", () => {
  it("prefers a well-priced piece in a suiting colour that works with the wardrobe", () => {
    const good = cand({ name: "Navy overshirt" });
    const pricey = cand({ name: "Navy wool overcoat", url: "https://www.myntra.com/coat/2/buy", category: "overcoat", price: 4800, mrp: null });
    const clash = cand({ name: "Neon orange overshirt", url: "https://www.myntra.com/neon/3/buy", colors: [{ name: "neon orange", hex: "#FF6A00" }] });
    const r = rankPicks([pricey, clash, good], ctx());
    expect(r.map((x) => x.name)).toEqual(["Navy overshirt", "Navy wool overcoat", "Neon orange overshirt"]);
    expect(r[0].unlocks).toBeGreaterThan(0);
    expect(r[0].goesWith).toBeGreaterThan(0);
    expect(r[0].reason).toBe(`Navy overshirt. Goes with ${r[0].goesWith} things you own. ₹1,499, 40% off.`);
  });

  it("pushes down near-duplicates of owned pieces and things like dismissed picks", () => {
    const dupe = cand({ name: "White oxford shirt", url: "https://www.myntra.com/w/4/buy", categoryGroup: "top", category: "shirt", colors: [{ name: "white", hex: "#F7F5F0" }] });
    const fresh = cand({ name: "Navy shirt", url: "https://www.myntra.com/n/5/buy", categoryGroup: "top", category: "shirt" });
    const r = rankPicks([dupe, fresh], ctx());
    expect(r[0].name).toBe("Navy shirt");
    expect(r[1].duplicateOf).toBe("White oxford shirt");
    expect(r[1].reason).toMatch(/Close to your white oxford shirt\./);

    const disliked = rankPicks([fresh], ctx({ dismissed: [{ categoryGroup: "top", category: "shirts", colors: [{ name: "navy", hex: "#1F2A44" }] }] }))[0];
    expect(disliked.score).toBeLessThan(r[0].score);
    expect(disliked.parts.penalty).toBeGreaterThanOrEqual(0.3);
  });

  it("drops exact wishlist URLs and flags over-budget prices", () => {
    const c = cand({});
    expect(rankPicks([c], ctx({ wishlist: [{ name: "x", sourceUrl: c.url, categoryGroup: "top", category: "shirt", colors: [] }] }))).toHaveLength(0);
    const over = rankPicks([cand({ price: 9000, mrp: null })], ctx({ remaining: () => 3000 }))[0];
    expect(over.parts.price).toBe(0);
    expect(over.reason).toMatch(/over this month's budget\.$/);
  });

  it("says when a price came from search results", () => {
    const r = rankPicks([cand({ priceVerified: false, mrp: null })], ctx())[0];
    expect(r.reason).toMatch(/₹1,499, price not verified\.$/);
  });
});

describe("pieces", () => {
  it("tasteWords splits likes from avoids", () => {
    const t = tasteWords("Prefers navy and olive. Avoids neon prints.");
    expect(t.likes.has("navy")).toBe(true);
    expect(t.avoids.has("neon")).toBe(true);
    expect(t.likes.has("neon")).toBe(false);
  });
  it("goesWith counts complementary owned pieces only", () => {
    expect(goesWith(cand({ categoryGroup: "top", category: "shirt" }), owned)).toBe(4); // 2 bottoms + 2 shoes
  });
  it("discountPct", () => {
    expect(discountPct(1499, 2499)).toBe(40);
    expect(discountPct(1499, null)).toBeNull();
    expect(discountPct(2500, 2499)).toBeNull();
  });
  it("reasonLine is plain copy", () => {
    const line = reasonLine({ colors: [{ name: "Olive", hex: "#5B5E2E" }], category: "chinos", name: "x", goesWith: 0, unlocks: 3, price: 39.5, currency: "CAD", discountPct: null, priceVerified: true, duplicateOf: null });
    expect(line).toBe("Olive chinos. Unlocks 3 new looks. $39.50.");
    expect(line).not.toMatch(/[—–!]/);
  });
});

describe("reason colour", () => {
  it("prefers the colour in the product name over the searched colour", async () => {
    const { colourInName, reasonLine } = await import("./rank");
    expect(colourInName("Khaki Double Breasted Tailored Long Wool Coat")).toBe("khaki");
    expect(colourInName("Women Beige Solid Single-Breasted Coat")).toBe("beige");
    expect(colourInName("Regular Fit Shirt")).toBeUndefined();
    const line = reasonLine({ colors: [{ name: "olive", hex: "#556B2F" }], category: "overcoat", name: "Khaki Double Breasted Coat", goesWith: 3, unlocks: 0, price: 4499, currency: "INR", discountPct: null, priceVerified: false, duplicateOf: null });
    expect(line.startsWith("Khaki overcoat.")).toBe(true);
  });
});

describe("pick art", () => {
  it("draws the right kind of garment", async () => {
    const { shapeFor, pickArtUrl } = await import("./art");
    expect(shapeFor("overcoat Khaki Double Breasted Coat", "outerwear")).toBe("blazer");
    expect(shapeFor("loafers Tan suede", "footwear")).toBe("loafers");
    expect(shapeFor("item", "bottom")).toBe("trousers");
    expect(pickArtUrl({ name: "Navy shirt", category: "shirt", colors: [{ hex: "#1F2A44" }] })).toMatch(/^data:image\/svg\+xml/);
  });
});

describe("expanding the wardrobe they actually wear", () => {
  // Someone who lives in tees and polos: 5 tops (worn a lot), 2 trousers, no jacket.
  const teeLover = [
    item("a", { categoryGroup: "top", category: "t-shirt", name: "Black tee", colors: [{ name: "black", hex: "#16161A" }], wearCount: 12, formality: 2 }),
    item("b", { categoryGroup: "top", category: "t-shirt", name: "Sage tee", colors: [{ name: "sage", hex: "#9CAF88" }], wearCount: 9, formality: 2 }),
    item("c", { categoryGroup: "top", category: "polo", name: "Navy polo", colors: [{ name: "navy", hex: "#1F2A44" }], wearCount: 7, formality: 2 }),
    item("d", { categoryGroup: "top", category: "polo", name: "Burgundy polo", colors: [{ name: "burgundy", hex: "#6D1A2A" }], wearCount: 5, formality: 2 }),
    item("e", { categoryGroup: "top", category: "t-shirt", name: "Cream tee", colors: [{ name: "cream", hex: "#EEE3CC" }], wearCount: 6, formality: 2 }),
    item("f", { categoryGroup: "bottom", category: "trousers", name: "Navy trousers", colors: [{ name: "navy", hex: "#1F2A44" }], wearCount: 8, formality: 2 }),
    item("g", { categoryGroup: "bottom", category: "jeans", name: "Blue jeans", colors: [{ name: "blue", hex: "#3B6FB6" }], wearCount: 10, formality: 2 }),
  ];
  const c2 = (over: Partial<RankContext> = {}) => ctx({ owned: teeLover, ...over });

  it("a well-priced tee in a new colour beats an equally priced jacket for someone who lives in tees", () => {
    const tee = cand({ name: "Olive tee", url: "https://x.com/olive-tee", categoryGroup: "top", category: "t-shirt", colors: [{ name: "olive", hex: "#5B5E2E" }], price: 1299, mrp: null, formality: 2 });
    const jacket = cand({ name: "Olive jacket", url: "https://x.com/olive-jacket", categoryGroup: "outerwear", category: "jacket", colors: [{ name: "olive", hex: "#5B5E2E" }], price: 1299, mrp: null, formality: 2 });
    const [first] = rankPicks([jacket, tee], c2());
    expect(first.name).toBe("Olive tee");
    expect(first.parts.affinity).toBeGreaterThan(0.8);
  });

  it("a store best seller ranks above an otherwise identical piece and says so", () => {
    const base = { categoryGroup: "top" as const, category: "t-shirt", colors: [{ name: "white", hex: "#F5F3EE" }], price: 999, mrp: null, formality: 2 };
    const popular = cand({ ...base, name: "Boxy tee A", url: "https://x.com/a", popularity: 1 });
    const plain = cand({ ...base, name: "Boxy tee B", url: "https://x.com/b", popularity: 0 });
    const [first] = rankPicks([plain, popular], c2());
    expect(first.url).toBe("https://x.com/a");
    expect(first.reason).toContain("A best seller.");
  });

  it("diversify keeps a mix instead of a wall of one kind", () => {
    const tops = Array.from({ length: 8 }, (_, i) => cand({ name: `Tee ${i}`, url: `https://x.com/t${i}`, categoryGroup: "top", category: "t-shirt", price: 999 - i, mrp: null, formality: 2 }));
    const pants = [0, 1].map((i) => cand({ name: `Trouser ${i}`, url: `https://x.com/p${i}`, categoryGroup: "bottom", category: "trousers", price: 1500, mrp: null, formality: 2 }));
    const picked = diversify(rankPicks([...tops, ...pants], c2()), 6);
    expect(picked).toHaveLength(6);
    expect(picked.filter((p) => p.categoryGroup === "bottom").length).toBeGreaterThanOrEqual(2);
    expect(picked.filter((p) => p.categoryGroup === "top").length).toBeGreaterThanOrEqual(3);
  });
});

describe("a store's picks are a mix", () => {
  it("at most 2 accessories and 4 of one kind, even when they score highest", () => {
    const bandanas = Array.from({ length: 6 }, (_, i) => cand({ name: `Bandana ${i}`, url: `https://x.com/b${i}`, categoryGroup: "accessory", category: "bandana", price: 900, mrp: null }));
    const pants = Array.from({ length: 6 }, (_, i) => cand({ name: `Trouser ${i}`, url: `https://x.com/p${i}`, categoryGroup: "bottom", category: "trousers", price: 1500, mrp: null, formality: 2 }));
    const tees = Array.from({ length: 3 }, (_, i) => cand({ name: `Tee ${i}`, url: `https://x.com/t${i}`, categoryGroup: "top", category: "t-shirt", price: 999, mrp: null, formality: 2 }));
    const picked = diversify(rankPicks([...bandanas, ...pants, ...tees], ctx()), 12);
    expect(picked.filter((p) => p.categoryGroup === "accessory").length).toBeLessThanOrEqual(2);
    expect(picked.filter((p) => p.categoryGroup === "bottom").length).toBeLessThanOrEqual(4);
    expect(picked.filter((p) => p.categoryGroup === "top").length).toBe(3);
  });
});

describe("pool hygiene", () => {
  it("drops gift cards, prices in currencies Atelier can't budget in, and prices far above normal; marks down pricey ones", () => {
    const gift = cand({ name: "Gift Card", url: "https://x.com/gift", categoryGroup: "top", category: "item" });
    const baht = cand({ name: "Wool jacket", url: "https://x.com/thb", currency: "THB" });
    const fair = cand({ name: "Navy tee", url: "https://x.com/fair", categoryGroup: "top", category: "t-shirt", price: 1200, mrp: null });
    const lux = cand({ name: "Navy tee lux", url: "https://x.com/lux", categoryGroup: "top", category: "t-shirt", price: 12000, mrp: null });
    const pricey = cand({ name: "Navy tee heavyweight", url: "https://x.com/pricey", categoryGroup: "top", category: "t-shirt", price: 3800, mrp: null });
    // More than 4× a normal price for its kind is dropped (lux at 10×); a little above normal is only marked down.
    const out = rankPicks([gift, baht, fair, lux, pricey], ctx());
    expect(out.map((p) => p.url).sort()).toEqual(["https://x.com/fair", "https://x.com/pricey"]);
  });

  it("keeps a premium label's normal prices but drops a one-off far above the rest", () => {
    const shirt = (i: number, price: number) => cand({ name: `Linen shirt ${i}`, url: `https://x.com/s${i}`, categoryGroup: "top", category: "shirt", price, mrp: null });
    const out = rankPicks([shirt(1, 11000), shirt(2, 12000), shirt(3, 12500), shirt(4, 40000)], ctx());
    expect(out.map((p) => p.url).sort()).toEqual(["https://x.com/s1", "https://x.com/s2", "https://x.com/s3"]);
  });

  it("leaves out plus-size listings unless they wear them, and the same product listed twice", () => {
    const a = cand({ name: "HERE&NOW Rigo Plus Size Men White Tee", url: "https://x.com/plus1", categoryGroup: "top", category: "t-shirt", price: 482, mrp: null });
    const b = cand({ name: "Ace Blue Textured Cotton Polo", brand: "Andamen", url: "https://x.com/polo1", categoryGroup: "top", category: "polo", price: 2099, mrp: null });
    const dup = { ...b, url: "https://x.com/polo2" };
    expect(rankPicks([a, b, dup], ctx()).map((p) => p.url)).toEqual(["https://x.com/polo1"]);
    expect(rankPicks([a], ctx({ plusSize: true })).length).toBe(1);
  });
});

describe("what the owner asked for comes first", () => {
  const tee = (i: number, over: Partial<PickCandidate> = {}) => cand({ name: `Heavy tee ${i}`, url: `https://x.com/tee${i}`, categoryGroup: "top", category: "t-shirt", colors: [{ name: "white", hex: "#F5F3EE" }], price: 999, mrp: null, formality: 2, ...over });
  const jacket = (i: number) => cand({ name: `Navy jacket ${i}`, url: `https://x.com/j${i}`, categoryGroup: "outerwear", category: "jacket", price: 2499, mrp: 3999 });
  const pant = (i: number) => cand({ name: `Navy trousers ${i}`, url: `https://x.com/p${i}`, categoryGroup: "bottom", category: "trousers", price: 1499, mrp: null, formality: 2 });

  it("a request for t-shirts puts t-shirts above pieces that otherwise score higher, and says so", () => {
    const without = rankPicks([jacket(1), tee(1)], ctx());
    expect(without[0].category).toBe("jacket"); // the wardrobe alone prefers the jacket
    const withIt = rankPicks([jacket(1), tee(1)], ctx({ intent: parseIntent("I want to buy a few tshirts next") }));
    expect(withIt[0].category).toBe("t-shirt");
    expect(withIt[0].intentMatch).toBe("exact");
    expect(withIt[0].parts.intent).toBeCloseTo(0.3);
    expect(withIt[0].reason).toContain("What you asked for.");
  });

  it("diversify lets the request fill most of the selection and keeps a few of the rest", () => {
    const cands = [...Array.from({ length: 10 }, (_, i) => tee(i, { price: 999 - i })), jacket(1), jacket(2), pant(1), pant(2)];
    const plain = diversify(rankPicks(cands, ctx()), 8);
    const asked = diversify(rankPicks(cands, ctx({ intent: parseIntent("a few t-shirts") })), 8);
    const tees = (xs: { category: string }[]) => xs.filter((p) => p.category === "t-shirt").length;
    expect(tees(asked)).toBeGreaterThanOrEqual(6);
    expect(tees(asked)).toBeLessThan(8 + 1);
    expect(tees(asked)).toBeGreaterThan(tees(plain));
    expect(asked[0].category).toBe("t-shirt");
  });

  it("kinds they said no to and prices over their ceiling sink", () => {
    const it2 = parseIntent("trousers under 1200, no jackets");
    const out = rankPicks([jacket(1), pant(1), pant(2)].map((c, i) => (i === 2 ? { ...c, price: 999 } : c)), ctx({ intent: it2 }));
    expect(out[0].url).toBe("https://x.com/p2"); // asked-for and under the ceiling
    expect(out.at(-1)!.category).toBe("jacket");
    expect(out.find((p) => p.url === "https://x.com/p1")!.parts.intent).toBeLessThan(0.3); // over 1200
  });

  it("a wanted colour nudges the right piece up", () => {
    const navy = tee(1, { colors: [{ name: "navy", hex: "#1F2A44" }], name: "Navy tee" });
    const white = tee(2, { name: "White tee" });
    const out = rankPicks([white, navy], ctx({ intent: parseIntent("navy t-shirts") }));
    expect(out[0].name).toBe("Navy tee");
  });
});

describe("store photos", () => {
  it("a pick with a store photo ranks above the same pick without one", () => {
    const base = { categoryGroup: "top" as const, category: "t-shirt", price: 999, mrp: null, formality: 2 };
    const photo = cand({ ...base, name: "Tee A", url: "https://x.com/a", image: "https://cdn.x.com/a.jpg" });
    const none = cand({ ...base, name: "Tee B", url: "https://x.com/b", image: null });
    const out = rankPicks([none, photo], ctx());
    expect(out[0].url).toBe("https://x.com/a");
    expect(out[1].parts.penalty - out[0].parts.penalty).toBeCloseTo(0.06);
  });
});
