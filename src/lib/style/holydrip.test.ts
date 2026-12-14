import { describe, expect, it } from "vitest";
import { tasteWords } from "@/lib/stores/rank";
import { fitTips, styleGuide, tasteFromGuide, undertoneOf } from "./holydrip";

const broadShort = { heightCm: 170, weightKg: 75, chestCm: 102, waistCm: 92, shoulderCm: 52, thighCm: 65 };

describe("undertoneOf", () => {
  it("reads golden/olive skin as warm, pink as cool, grey as neutral", () => {
    expect(undertoneOf("#A0663F")).toBe("warm");
    expect(undertoneOf("#E0AC69")).toBe("warm");
    expect(undertoneOf("#E8B4B8")).toBe("cool");
    expect(undertoneOf("#808080")).toBe("neutral");
    expect(undertoneOf(null)).toBeNull();
    expect(undertoneOf("not a colour")).toBeNull();
  });
});

describe("fitTips", () => {
  it("adds height, broad-frame, softer-middle and thigh advice for a broad 170 cm build", () => {
    const titles = fitTips(broadShort, "masculine").map((t) => t.title);
    expect(titles).toEqual(expect.arrayContaining(["Height", "Broad frame", "Softer middle", "Strong thighs"]));
    expect(titles).not.toContain("Lean frame");
  });
  it("gives a tall lean build the lean advice and none of the others", () => {
    const titles = fitTips({ heightCm: 188, weightKg: 66, chestCm: 90, waistCm: 76, shoulderCm: 44, thighCm: 50 }, "masculine").map((t) => t.title);
    expect(titles).toContain("Lean frame");
    expect(titles).not.toEqual(expect.arrayContaining(["Height"]));
    expect(titles).not.toContain("Softer middle");
  });
  it("always includes the two universal rules, even with no measurements", () => {
    expect(fitTips({}, "neutral").map((t) => t.title)).toEqual(["Skim, don't cling or swamp", "No skinny anything"]);
  });
});

describe("tasteFromGuide", () => {
  const warm = tasteFromGuide(styleGuide({ skinTone: "#A0663F", measurements: broadShort, bodyFrame: "masculine" }));

  it("fits the 1,200-char taste profile and leads with colour and fit (Shop reads 400 chars)", () => {
    expect(warm.length).toBeLessThanOrEqual(1200);
    expect(warm.slice(0, 400)).toMatch(/Warm undertone/);
    expect(warm).toMatch(/Fit focus: Height, Broad frame, Softer middle, Strong thighs\./);
  });

  it("never makes Shop's ranker dislike the neutrals or pieces it recommends", () => {
    const { likes, avoids } = tasteWords(warm);
    for (const w of ["ivory", "white", "jackets", "stripes", "coats", "sneakers", "navy", "black"]) expect(avoids.has(w)).toBe(false);
    for (const w of ["skinny", "oversized", "logos"]) expect(avoids.has(w)).toBe(true);
    expect(likes.has("ivory")).toBe(true);
  });

  it("uses the cool palette for cool skin and keeps camel out of it", () => {
    const cool = tasteFromGuide(styleGuide({ skinTone: "#E8B4B8", measurements: {}, bodyFrame: "feminine" }));
    expect(cool).toMatch(/Cool undertone/);
    expect(tasteWords(cool).avoids.has("camel")).toBe(true);
  });
});
