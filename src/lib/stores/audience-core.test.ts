import { describe, expect, it } from "vitest";
import { audienceFits, needsAudienceCheck } from "./audience-core";

describe("AI department check: which picks need it, and what it keeps", () => {
  it("only checks unlabelled products, and only for a men's or women's Shop", () => {
    expect(needsAudienceCheck("The Mahika", "masculine")).toBe(true);
    expect(needsAudienceCheck("Space Cadet T-Shirt", "masculine")).toBe(true);
    expect(needsAudienceCheck("Riviera Tee - Men", "masculine")).toBe(false);
    expect(needsAudienceCheck("WASHED GREY T-SHIRT [UNISEX]", "masculine")).toBe(false);
    expect(needsAudienceCheck("Last Judgement Baby Tee", "masculine")).toBe(false); // already caught by the word filter
    expect(needsAudienceCheck("The Mahika", "neutral")).toBe(false);
  });
  it("drops women's and children's pieces for men, men's and children's for women; unknown is kept", () => {
    expect(audienceFits("women", "masculine")).toBe(false);
    expect(audienceFits("kids", "masculine")).toBe(false);
    expect(audienceFits("men", "masculine")).toBe(true);
    expect(audienceFits("unisex", "masculine")).toBe(true);
    expect(audienceFits("men", "feminine")).toBe(false);
    expect(audienceFits("kids", "neutral")).toBe(false);
    expect(audienceFits(undefined, "masculine")).toBe(true);
  });
});
