import { describe, expect, it } from "vitest";
import { parseIntent } from "./intent";
import { buildBrief, buildQueries, priceCap, SearchAnswerSchema, sizeHints, suitingColours, type BriefInput } from "./query";

const input = (over: Partial<BriefInput> = {}): BriefInput => ({
  store: { name: "Myntra", domain: "myntra.com", currency: "INR" },
  frame: "masculine",
  tasteProfile: "Prefers navy and olive, relaxed cotton shirts. Avoids loud prints.",
  suit: suitingColours("#8D5A3B", "#1A1410"),
  sizes: sizeHints({ chestCm: 100, waistCm: 82 }, "masculine"),
  needs: [{ label: "Navy blazer", categoryGroup: "outerwear", color: "navy", looks: 12 }, { label: "White sneakers", categoryGroup: "footwear", color: "white" }],
  occasions: ["office", "casual"],
  fits: ["relaxed"],
  remaining: 6000,
  avoid: ["red kurta"],
  maxProducts: 10,
  ...over,
});

describe("colours and sizes", () => {
  it("deep warm skin gets rich warm colours; no skin tone gets neutrals", () => {
    expect(suitingColours("#6B4226").names).toContain("mustard");
    expect(suitingColours(null).names).toEqual(["navy", "white", "grey", "olive", "black"]);
    expect(suitingColours("#F1D3C4", "#2B1B12").note).toMatch(/cool/);
  });
  it("only size labels come out of measurements", () => {
    expect(sizeHints({ chestCm: 100, waistCm: 82 }, "masculine")).toEqual(["tops in size M", "trousers in waist 32"]);
    expect(sizeHints({}, "feminine")).toEqual([]);
  });
});

describe("queries and brief", () => {
  it("one query per need, with audience, colour and a price cap", () => {
    const q = buildQueries(input());
    expect(q[0]).toBe("men's navy relaxed fit blazer under ₹6,000");
    expect(q[1]).toMatch(/^men's white relaxed fit sneakers under ₹6,000$/);
  });
  it("price cap is twice typical, never above the budget left", () => {
    expect(priceCap("top", "INR", null)).toBe(3000);
    expect(priceCap("outerwear", "INR", 2000)).toBe(2000);
    expect(priceCap("top", "CAD", 0)).toBe(80);
  });
  it("carries attributes, sizes and prices only: no measurements, photos or names", () => {
    const b = buildBrief(input());
    expect(b.prompt).toContain("myntra.com");
    expect(b.prompt).toContain("tops in size M");
    expect(b.prompt).toContain("Budget left this month: ₹6,000");
    expect(b.prompt).toContain("They don't want: red kurta");
    expect(b.prompt).not.toMatch(/100 ?cm|82|#8D5A3B|photo|data:image/i);
    expect(b.system).toMatch(/Never invent/);
  });
});

describe("answer schema", () => {
  it("keeps good products and drops malformed ones", () => {
    const r = SearchAnswerSchema.parse({ products: [{ url: "https://www.myntra.com/a/1/buy", name: "Shirt", price: "₹1,299", categoryGroup: "nonsense", formality: 9 }, { name: "no url" }] });
    expect(r.products).toHaveLength(1);
    expect(r.products[0]).toMatchObject({ price: 1299, categoryGroup: "top", formality: 5 });
  });
});

describe("staples in the brief", () => {
  it("alternates what they wear most (best sellers in a new colour) with the gaps, and the brief asks for a mix", () => {
    const withStaples = { ...input(), staples: [{ category: "t-shirt", categoryGroup: "top" as const, owned: 6, colors: ["black", "sage"], tryColor: "olive" }] };
    const q = buildQueries(withStaples);
    expect(q[0]).toMatch(/best selling olive .*t-shirt/i);
    expect(q.length).toBeGreaterThan(1);
    const b = buildBrief(withStaples);
    expect(b.prompt).toContain("What they wear most");
    expect(b.prompt).toContain("t-shirt (owns 6, in black, sage); try olive");
    expect(b.prompt).toMatch(/Favour popular, best-selling items/);
  });
});

describe("what they asked for in the brief", () => {
  it("leads the brief and the searches", () => {
    const b = buildBrief(input({ intent: parseIntent("A few t-shirts, maybe olive, under 1200") }));
    expect(b.prompt).toMatch(/TOP PRIORITY.*"A few t-shirts, maybe olive, under 1200" \(t-shirts, in olive, under 1200\)/);
    expect(b.queries[0]).toContain("olive");
    expect(b.queries[0]).toContain("t-shirts under ₹1,200");
    expect(b.prompt).toContain("After what they asked for");
  });

  it("free text with no kind is searched as written; no request leaves the brief as before", () => {
    expect(buildQueries(input({ intent: parseIntent("something for a beach trip") }))[0]).toContain("something for a beach trip");
    expect(buildBrief(input()).prompt).not.toContain("TOP PRIORITY");
  });
});
