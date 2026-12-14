import { describe, expect, it } from "vitest";
import { ETHNIC_OWNED_THRESHOLD, countEthnicPieces, indianWearHelp, indianWearState, isIndianPiece } from "./indian-wear";
import { categorySuggestions, visibleGroups, CORE_GROUPS, DEFAULT_CURRENCY, formatMoney } from "./constants";

describe("indianWearState (effective rule)", () => {
  it("is off by default", () => {
    expect(indianWearState(undefined, 0)).toMatchObject({ on: false, setting: false, reason: null });
    expect(indianWearState(false, 1)).toMatchObject({ on: false, reason: null });
  });
  it("is on when the setting is on", () => {
    expect(indianWearState(true, 0)).toMatchObject({ on: true, setting: true, reason: "setting" });
  });
  it("is on when the owner owns at least two ethnic pieces, and says so", () => {
    expect(ETHNIC_OWNED_THRESHOLD).toBe(2);
    const s = indianWearState(false, 2);
    expect(s).toMatchObject({ on: true, setting: false, reason: "owned" });
    expect(indianWearHelp(s)).toMatch(/because you own 2 Indian pieces/);
    expect(indianWearHelp(indianWearState(false, 0))).not.toMatch(/because/);
  });
  it("counts only the ethnic groups toward the threshold", () => {
    const items = [
      { categoryGroup: "ethnic_top" as const, category: "kurta" },
      { categoryGroup: "drape" as const, category: "saree" },
      { categoryGroup: "footwear" as const, category: "juttis" },
      { categoryGroup: "top" as const, category: "shirt" },
    ];
    expect(countEthnicPieces(items)).toBe(2);
  });
});

describe("isIndianPiece", () => {
  it("covers ethnic groups and Indian shoes, jewellery and bags", () => {
    expect(isIndianPiece({ categoryGroup: "ethnic_bottom", category: "churidar" })).toBe(true);
    expect(isIndianPiece({ categoryGroup: "drape", category: "dupatta" })).toBe(true);
    expect(isIndianPiece({ categoryGroup: "footwear", category: "mojaris" })).toBe(true);
    expect(isIndianPiece({ categoryGroup: "jewellery", category: "earrings", name: "Gold jhumkas" })).toBe(true);
    expect(isIndianPiece({ categoryGroup: "bag", category: "potli" })).toBe(true);
  });
  it("leaves Western pieces and plain stoles alone", () => {
    expect(isIndianPiece({ categoryGroup: "footwear", category: "chelsea boots" })).toBe(false);
    expect(isIndianPiece({ categoryGroup: "drape", category: "stole", name: "Grey wool stole" })).toBe(false);
    expect(isIndianPiece({ categoryGroup: "outerwear", category: "parka" })).toBe(false);
  });
});

describe("wardrobe labels", () => {
  it("offers the Western core plus owned groups; ethnic groups only when owned or on", () => {
    expect(visibleGroups([], false)).toEqual([...CORE_GROUPS]);
    expect(visibleGroups([], false)).not.toContain("ethnic_top");
    expect(visibleGroups(["drape"], false)).toEqual([...CORE_GROUPS, "drape"]);
    expect(visibleGroups([], true)).toEqual([...CORE_GROUPS, "ethnic_top", "ethnic_bottom", "ethnic_set", "drape"]);
  });
  it("hides Indian category names in Western groups when off", () => {
    expect(categorySuggestions("footwear", false)).not.toContain("juttis");
    expect(categorySuggestions("footwear", false)).toContain("chelsea boots");
    expect(categorySuggestions("footwear", true)).toContain("juttis");
  });
  it("formats money in CAD by default", () => {
    expect(DEFAULT_CURRENCY).toBe("CAD");
    expect(formatMoney(250, null)).toBe("$250");
    expect(formatMoney(2500, "INR")).toBe("₹2,500");
  });
});
