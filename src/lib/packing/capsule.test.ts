import { describe, expect, it } from "vitest";
import { buildCapsule, candidateLooks, capsuleCoversDays, type PackDay } from "./capsule";
import { WARDROBE, item, weather } from "../stylist/evals/fixtures";
import { parseClimate, parseTripForecast, splitWindow, toSnapshot, weatherNote } from "./forecast";
import { essentialsFor } from "./essentials";

const mild = weather({ feelsLikeC: 18, minC: 14, maxC: 22 });
const cold = weather({ feelsLikeC: 4, minC: 1, maxC: 7 });

function irredundant(items: typeof WARDROBE, days: PackDay[], ids: string[]) {
  return ids.every((id) => !capsuleCoversDays(items, days, ids.filter((x) => x !== id)));
}

describe("buildCapsule", () => {
  const days: PackDay[] = [
    { date: "2026-12-01", occasion: "casual", weather: mild },
    { date: "2026-12-02", occasion: "office", weather: mild },
    { date: "2026-12-03", occasion: "office", weather: mild },
    { date: "2026-12-04", occasion: "casual", weather: mild },
    { date: "2026-12-05", occasion: "wedding", weather: mild },
  ];
  const r = buildCapsule(WARDROBE, days);

  it("covers every day with a valid outfit made only of packed items", () => {
    expect(r.uncovered).toEqual([]);
    for (const d of r.days) {
      expect(d.itemIds.length).toBeGreaterThan(0);
      for (const id of d.itemIds) expect(r.itemIds).toContain(id);
      const looks = candidateLooks(WARDROBE, days.find((x) => x.date === d.date)!);
      expect(looks.some((l) => l.length === d.itemIds.length && l.every((id) => d.itemIds.includes(id)))).toBe(true);
    }
    expect(capsuleCoversDays(WARDROBE, days, r.itemIds)).toBe(true);
  });

  it("is minimal: dropping any packed item leaves a day uncovered", () => {
    expect(irredundant(WARDROBE, days, r.itemIds)).toBe(true);
  });

  it("re-uses pieces: far fewer items than a fresh outfit per day", () => {
    const naive = r.days.reduce((s, d) => s + d.itemIds.length, 0);
    expect(r.itemIds.length).toBeLessThan(naive);
  });

  it("finds the optimum on a tiny wardrobe (one versatile top + bottom + shoes)", () => {
    const tiny = [
      item({ id: "t1", categoryGroup: "top", category: "shirt", formality: 3, warmth: 2 }),
      item({ id: "t2", categoryGroup: "top", category: "shirt", formality: 3, warmth: 2 }),
      item({ id: "b1", categoryGroup: "bottom", category: "chinos", formality: 3, warmth: 2 }),
      item({ id: "b2", categoryGroup: "bottom", category: "jeans", formality: 2, warmth: 3 }),
      item({ id: "s1", categoryGroup: "footwear", category: "loafers", formality: 3 }),
      item({ id: "s2", categoryGroup: "footwear", category: "sneakers", formality: 2 }),
      item({ id: "coat", categoryGroup: "outerwear", category: "coat", formality: 3, warmth: 4 }),
    ];
    const d: PackDay[] = [
      { date: "2026-12-01", occasion: "office", weather: mild },
      { date: "2026-12-02", occasion: "casual", weather: mild },
      { date: "2026-12-03", occasion: "office", weather: cold },
    ];
    const c = buildCapsule(tiny, d);
    // office+casual can both be met by t + b1 + s1 (formality 3 is in both bands); the cold day adds the coat.
    expect(c.itemIds.length).toBe(4);
    expect(c.itemIds).toContain("coat");
    expect(c.days[2].itemIds).toContain("coat");
    expect(c.days[0].itemIds).not.toContain("coat");
    expect(irredundant(tiny, d, c.itemIds)).toBe(true);
  });

  it("reports days nothing in the wardrobe can cover, ignoring laundry/cooldown", () => {
    const dirty = WARDROBE.map((i) => ({ ...i, laundry: "laundry" as const, wornAt: Date.now() }));
    const c = buildCapsule(dirty, [
      { date: "2026-12-01", occasion: "casual", weather: mild },
      { date: "2026-12-02", occasion: "gym", weather: mild },
    ]);
    expect(c.uncovered).toEqual([]);
    const none = buildCapsule([item({ id: "x", categoryGroup: "top", category: "tee", formality: 1 })], [{ date: "2026-12-01", occasion: "wedding" }]);
    expect(none.uncovered).toEqual(["2026-12-01"]);
    expect(none.itemIds).toEqual([]);
  });

  it("is deterministic", () => {
    expect(buildCapsule(WARDROBE, days)).toEqual(r);
  });
});

describe("trip forecast helpers", () => {
  it("splits trips into forecast and climate windows", () => {
    expect(splitWindow("2026-12-01", "2026-12-05", "2026-11-29")).toEqual({ forecast: ["2026-12-01", "2026-12-05"], climate: null });
    expect(splitWindow("2026-12-10", "2026-12-20", "2026-11-29")).toEqual({ forecast: ["2026-12-10", "2026-12-14"], climate: ["2026-12-15", "2026-12-20"] });
    expect(splitWindow("2027-02-01", "2027-02-03", "2026-11-29")).toEqual({ forecast: null, climate: ["2027-02-01", "2027-02-03"] });
  });
  it("parses forecast and climate responses into day weather + notes", () => {
    const f = parseTripForecast({ daily: { time: ["2026-12-01"], temperature_2m_max: [10], temperature_2m_min: [2], precipitation_probability_max: [80], weather_code: [61] } });
    expect(f[0]).toMatchObject({ minC: 2, maxC: 10, precipitationProb: 80, source: "forecast" });
    expect(toSnapshot(f[0]).feelsLikeC).toBe(5);
    expect(weatherNote(f[0])).toBe("☂ 2 to 10°");
    const c = parseClimate({ daily: { time: ["2027-02-01", "2027-02-02"], temperature_2m_max: [30, null], temperature_2m_min: [22, 1], precipitation_sum: [0.2, 0] } });
    expect(c).toHaveLength(1);
    expect(weatherNote(c[0])).toBe("22 to 30° (typical)");
    expect(essentialsFor({ itemIds: [], days: [{ date: "x", occasion: "gym", itemIds: [], note: "☂ 2 to 10°" }] }).map((e) => e.key)).toEqual(
      expect.arrayContaining(["extra:umbrella", "extra:gymkit"]),
    );
  });
});
