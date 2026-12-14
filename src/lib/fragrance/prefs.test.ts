import { describe, expect, it } from "vitest";
import { buildLinks, dismissKey, isDupe, parsePrefs, recommendPrompt, researchLink } from "./prefs";

describe("perfume taste and suggestions", () => {
  it("reads saved taste safely, defaulting to crowd-pleasers", () => {
    expect(parsePrefs(undefined, "INR")).toEqual({ styles: ["crowd"], maxPrice: null, currency: "INR", notes: "", dismissed: [] });
    const p = parsePrefs({ styles: ["dupes", "crowd", "bogus", "dupes"], maxPrice: 2500.4, notes: "x".repeat(400) }, "INR");
    expect(p.styles).toEqual(["dupes", "crowd"]);
    expect(p.maxPrice).toBe(2500);
    expect(p.notes.length).toBe(300);
    expect(parsePrefs({ maxPrice: -5 }, "CAD").maxPrice).toBeNull();
  });
  it("spots dupes and inspired-by perfumes", () => {
    expect(isDupe("Club de Nuit Intense Man Armaf")).toBe(true);
    expect(isDupe("Khamrah by Lattafa")).toBe(true);
    expect(isDupe("Inspired by Aventus, 100ml EDP")).toBe(true);
    expect(isDupe("Bleu de Chanel EDP")).toBe(false);
  });
  it("keeps a product link only when the search really returned it, and always adds store searches", () => {
    const sources = [{ url: "https://www.amazon.in/dp/B0ABC/?ref=x" }];
    const ok = buildLinks({ name: "Club de Nuit Intense", brand: "Armaf", url: "https://www.amazon.in/dp/B0ABC/" }, sources, "INR");
    expect(ok[0]).toEqual({ label: "On Amazon", url: "https://www.amazon.in/dp/B0ABC/" });
    expect(ok.slice(1).map((l) => l.label)).toEqual(["Search Amazon", "Search Nykaa"]);
    const made = buildLinks({ name: "Club de Nuit Intense", brand: "Armaf", url: "https://www.amazon.in/dp/MADEUP" }, sources, "INR");
    expect(made.map((l) => l.label)).toEqual(["Search Amazon", "Search Nykaa"]);
    expect(made[0].url).toBe("https://www.amazon.in/s?k=Armaf%20Club%20de%20Nuit%20Intense");
  });
  it("asks for dupes with their originals, under the budget, for the gaps, and skips what was declined", () => {
    const prompt = recommendPrompt({
      collection: [{ id: "1", name: "Sauvage", brand: "Dior", family: "fresh", seasons: [], time: "any", addedAt: 0 }],
      prefs: { styles: ["dupes", "crowd"], maxPrice: 2000, currency: "INR", notes: "nothing too sweet", dismissed: [dismissKey("Khamrah", "Lattafa")] },
      cap: 2000,
      climate: { feelsC: 31, rainy: false, season: "summer" },
      gaps: ["aquatic"],
      who: "men's or unisex",
      country: "India",
    });
    expect(prompt).toContain("at most ₹2000");
    expect(prompt).toContain("Sauvage (Dior)");
    expect(prompt).toContain("name the original each one is inspired by");
    expect(prompt).toContain("mass-appealing");
    expect(prompt).toContain('"nothing too sweet"');
    expect(prompt).toContain("aquatic");
    expect(prompt).toContain("khamrah | lattafa");
  });
});

describe("research links", () => {
  it("keeps a Fragrantica page only when the search returned it", () => {
    const sources = [{ url: "https://www.fragrantica.com/perfume/Armaf/Club-de-Nuit-Intense-Man-14520.html" }];
    expect(researchLink("https://www.fragrantica.com/perfume/Armaf/Club-de-Nuit-Intense-Man-14520.html", sources)).toBe("https://www.fragrantica.com/perfume/Armaf/Club-de-Nuit-Intense-Man-14520.html");
    expect(researchLink("https://www.fragrantica.com/perfume/Made/Up-1.html", sources)).toBeNull();
    expect(researchLink("https://evil.example/fragrantica.com", sources)).toBeNull();
    expect(researchLink(null, sources)).toBeNull();
  });
});

describe("Middle Eastern and designer houses", () => {
  it("recognises the houses and names them in searches", async () => {
    const { fromPreferredHouse, preferredHouses } = await import("./prefs");
    expect(fromPreferredHouse("Lattafa Asad Eau de Parfum", ["middle_eastern"])).toBe(true);
    expect(fromPreferredHouse("Dior Sauvage EDT", ["designer"])).toBe(true);
    expect(fromPreferredHouse("Dolce & Gabbana Light Blue", ["designer"])).toBe(true);
    expect(fromPreferredHouse("Bella Vita CEO Man", ["middle_eastern", "designer"])).toBe(false);
    expect(fromPreferredHouse("Lattafa Asad", ["designer"])).toBe(false);
    expect(preferredHouses(["middle_eastern", "designer"])).toMatch(/Middle Eastern houses \(Lattafa, Armaf.*\) and designer houses \(Dior/);
    expect(preferredHouses(["crowd"])).toBe("");
  });
});

describe("knock-offs, samples and packs are not picks", () => {
  it("drops clone combos, inspired labels, gift packs and decants", async () => {
    const { isKnockoff } = await import("./prefs");
    expect(isKnockoff("PERFUMEPLUS Afnan 9PM | Armaf Club De Nuit Intense | Lattafa Asad Bourbon")).toBe(true);
    expect(isKnockoff("Perfume Plus Bvlgari AQVA Marine + Tom Ford Tobacco Vanille Inspired Perfume")).toBe(true);
    expect(isKnockoff("Ajmal Gold Series Non-Alcoholic Attar Giftpack Unisex")).toBe(true);
    expect(isKnockoff("Dior Sauvage 2ml sample")).toBe(true);
    expect(isKnockoff("Afnan Zimaya Sharaf Divine EDP")).toBe(false);
    expect(isKnockoff("Lattafa Asad Eau de Parfum 100ml")).toBe(false);
  });
});

describe("designer bottles have their own limit in suggestions", () => {
  it("asks for designer picks up to the designer limit", async () => {
    const { recommendPrompt, isDesignerHouse } = await import("./prefs");
    const p = recommendPrompt({ collection: [], prefs: { styles: ["designer", "middle_eastern"], maxPrice: null, currency: "INR", notes: "", dismissed: [] }, cap: 3000, designerCap: 12000, climate: { feelsC: 10, rainy: false, season: "winter" }, gaps: [], who: "men's", country: "India" });
    expect(p).toContain("at most ₹3000");
    expect(p).toContain("designer-house bottles may cost up to ₹12000");
    expect(isDesignerHouse("Dior Sauvage Eau de Parfum")).toBe(true);
    expect(isDesignerHouse("Lattafa Asad")).toBe(false);
  });
});
