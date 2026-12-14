import { describe, expect, it } from "vitest";
import { climateFrom, collectionGaps, gapReason, guessFamily, seasonFor, suitedFamilies, weatherScent, type FragranceEntry } from "./core";

const f = (name: string, family: FragranceEntry["family"], extra: Partial<FragranceEntry> = {}): FragranceEntry => ({ id: name, name, brand: null, family, seasons: [], time: "any", addedAt: 0, ...extra });

describe("perfumes: season, weather and collection gaps", () => {
  it("knows the Indian seasons and flips the southern hemisphere", () => {
    const mumbai = { lat: 19.07, lon: 72.87 };
    expect(seasonFor(new Date(2026, 4, 10), mumbai)).toBe("summer");
    expect(seasonFor(new Date(2026, 7, 10), mumbai)).toBe("monsoon");
    expect(seasonFor(new Date(2026, 11, 10), mumbai)).toBe("winter");
    expect(seasonFor(new Date(2026, 11, 10), { lat: 43.65, lon: -79.38 })).toBe("winter");
    expect(seasonFor(new Date(2026, 11, 10), { lat: -33.87, lon: 151.2 })).toBe("summer");
  });
  it("turns the coming days into a climate", () => {
    const hot = climateFrom([{ minC: 27, maxC: 35, precipitationProb: 10 }, { minC: 28, maxC: 36, precipitationProb: 20 }], "summer");
    expect(hot.feelsC).toBe(31.5);
    expect(hot.rainy).toBe(false);
    expect(suitedFamilies(hot)[0]).toBe("fresh");
    expect(suitedFamilies(climateFrom([{ minC: 2, maxC: 8, precipitationProb: 0 }], "winter"))[0]).toBe("spicy");
  });
  it("picks a light scent on a hot day and a warm one for a cold evening date", () => {
    const coll = [f("Acqua di Gio", "aquatic"), f("Spicebomb", "spicy", { time: "evening" }), f("Terre d'Hermès", "woody")];
    const hot = weatherScent(coll, { feelsC: 32, rainy: false, season: "summer" }, "Office")!;
    expect(hot.entry.name).toBe("Acqua di Gio");
    expect(hot.why).toMatch(/32°C/);
    expect(weatherScent(coll, { feelsC: 6, rainy: false, season: "winter" }, "Date")!.entry.name).toBe("Spicebomb");
    expect(weatherScent([], { feelsC: 20, rainy: false, season: "spring" }, "Casual")).toBeNull();
  });
  it("suggests what the collection lacks for the coming weather", () => {
    const coll = [f("A", "woody"), f("B", "spicy")];
    const hot = { feelsC: 31, rainy: false, season: "summer" as const };
    expect(collectionGaps(coll, hot)[0]).toBe("fresh");
    const add = gapReason("aquatic", coll, hot);
    expect(add.bonus).toBe(1);
    expect(add.reason).toBe("Adds an aquatic scent: your collection is woody and warm spicy, and the coming hot weather suits aquatic.");
    expect(gapReason("woody", [...coll, f("C", "woody")], hot).bonus).toBeLessThan(0.1);
  });
  it("guesses a family from the name when the AI isn't available", () => {
    expect(guessFamily("Oud Royale")).toBe("leather");
    expect(guessFamily("Vanilla Tonka")).toBe("gourmand");
    expect(guessFamily("Ocean Breeze")).toBe("aquatic");
    expect(guessFamily("Mystery")).toBeNull();
  });
});
