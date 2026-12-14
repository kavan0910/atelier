import { describe, expect, it } from "vitest";
import type { CategoryGroup } from "../db/schema";
import type { StylistItem } from "../stylist/types";
import { ARCHETYPES, archetypeGaps, archetypeItem, buildPools, ownsArchetype, unlocksFor, unlocksForMany } from "./gaps-core";

const mk = (id: string, categoryGroup: CategoryGroup, category: string, formality: number, hex: string, color: string, o: Partial<StylistItem> = {}): StylistItem => ({
  id, name: `${color} ${category}`, categoryGroup, category, formality, warmth: 2, colors: [{ name: color, hex }], laundry: "clean", occasions: ["casual"], ...o,
});

const OWNED: StylistItem[] = [
  mk("t1", "top", "t-shirt", 2, "#F5F5F5", "white"),
  mk("t2", "top", "t-shirt", 2, "#8D8D8D", "grey", { laundry: "laundry", wornAt: Date.now() }), // state is ignored
  mk("b1", "bottom", "jeans", 2, "#22304D", "indigo"),
  mk("s1", "footwear", "sneakers", 2, "#F5F3EE", "white"),
  mk("s2", "footwear", "juttis", 4, "#B08D57", "gold", { occasions: ["celebration"] }),
];

const WISH = {
  chinos: mk("w-chinos", "bottom", "chinos", 2, "#111111", "black"),
  sneakers: mk("w-sneak", "footwear", "sneakers", 2, "#111111", "black"),
  blazer: mk("w-blazer", "outerwear", "blazer", 3, "#1F2A44", "navy"),
  set: mk("w-set", "ethnic_set", "kurta set", 5, "#7A1F2B", "maroon", { occasions: ["wedding"] }),
  owned: OWNED[0],
};

describe("unlocksForMany (fixture wardrobe, Indian wear on)", () => {
  const r = unlocksForMany(OWNED, Object.values(WISH), { indianWear: true });
  it("counts new looks per wishlist piece", () => {
    expect(r.get("w-chinos")!.count).toBe(4); // 2 tops × 2 shoes (juttis pass casual footwear band)
    expect(r.get("w-sneak")!.count).toBe(2); // 2 bases
    expect(r.get("w-blazer")!.count).toBe(4); // 2 bases × 2 shoes
    expect(r.get("w-set")!.count).toBe(1); // celebration: with the white sneakers; wedding: juttis clash in colour
    expect(r.get("t1")!.count).toBe(0); // already owned
  });
  it("reports per-occasion counts and an example look containing the piece", () => {
    const set = r.get("w-set")!;
    expect(Object.keys(set.byOccasion)).toEqual(["celebration"]);
    expect([...(set.example ?? [])].sort()).toEqual(["s1", "w-set"]);
    expect(r.get("w-chinos")!.example).toContain("w-chinos");
  });
  it("is deterministic", () => {
    const again = unlocksForMany(OWNED, Object.values(WISH), { indianWear: true });
    for (const [k, v] of r) expect(again.get(k)).toEqual(v);
  });
  it("respects partner caps", () => {
    const pools = buildPools(OWNED, ["casual"], true);
    expect(unlocksFor(WISH.chinos, pools, { partnerCap: 1 }).count).toBe(1);
  });
  it("drops looks that clash", () => {
    const owned = [mk("p", "bottom", "skirt", 2, "#E79BB3", "pink"), mk("s", "footwear", "sneakers", 2, "#E79BB3", "pink")];
    const orange = mk("o", "top", "shirt", 2, "#D06A22", "orange");
    expect(unlocksFor(orange, buildPools(owned, ["casual"])).count).toBe(0);
    expect(unlocksFor(orange, buildPools(owned, ["casual"]), { harmonyMin: 0 }).count).toBe(1);
  });
});

describe("unlocksForMany with Indian wear off (default)", () => {
  const r = unlocksForMany(OWNED, Object.values(WISH));
  it("leaves Indian pieces out as partners and as candidates", () => {
    expect(r.get("w-chinos")!.count).toBe(2); // juttis no longer partner: 2 tops × white sneakers
    expect(r.get("w-set")!.count).toBe(0);
  });
});

describe("archetype gaps", () => {
  it("suggests Western staples by default and Indian staples only when enabled", () => {
    const indianKeys = ARCHETYPES.filter((a) => a.indian).map((a) => a.key);
    expect(indianKeys).toEqual(expect.arrayContaining(["white-kurta", "juttis", "silk-saree", "festive-kurta-set"]));
    const off = archetypeGaps(OWNED, { climate: { cold: true }, frame: "feminine", limit: 40 }).map((g) => g.key);
    expect(off.some((k) => indianKeys.includes(k))).toBe(false);
    expect(off).toEqual(expect.arrayContaining(["winter-coat", "merino-knit"]));
    const on = archetypeGaps(OWNED, { climate: { cold: true }, frame: "feminine", limit: 40, indianWear: true }).map((g) => g.key);
    expect(on.some((k) => indianKeys.includes(k))).toBe(true);
  });

  it("skips staples already owned", () => {
    const sneakers = ARCHETYPES.find((a) => a.key === "white-sneakers")!;
    const tee = ARCHETYPES.find((a) => a.key === "white-tee")!;
    expect(ownsArchetype(sneakers, OWNED)).toBe(true);
    expect(ownsArchetype(tee, OWNED)).toBe(true);
    expect(ownsArchetype(ARCHETYPES.find((a) => a.key === "navy-blazer")!, OWNED)).toBe(false);
  });
  it("ranks missing staples by looks × relevance, deterministically", () => {
    const gaps = archetypeGaps(OWNED, { climate: { rainy: true }, limit: 20 });
    const keys = gaps.map((g) => g.key);
    expect(keys).not.toContain("white-sneakers");
    expect(keys).not.toContain("white-tee");
    expect(keys).not.toContain("black-dress"); // feminine-only, neutral frame
    expect(gaps.every((g) => g.looks > 0 && g.score > 0)).toBe(true);
    for (let i = 1; i < gaps.length; i++) expect(gaps[i - 1].score).toBeGreaterThanOrEqual(gaps[i].score);
    expect(archetypeGaps(OWNED, { climate: { rainy: true }, limit: 20 })).toEqual(gaps);
    // rain gear is boosted in a rainy climate and penalised elsewhere
    const rainy = gaps.find((g) => g.key === "rain-shoes")!;
    const dry = archetypeGaps(OWNED, { climate: { rainy: false }, limit: 20 }).find((g) => g.key === "rain-shoes")!;
    expect(rainy.relevance).toBeGreaterThan(dry.relevance);
  });
  it("offers frame-specific staples to that frame", () => {
    expect(archetypeGaps(OWNED, { frame: "feminine", limit: 20 }).map((g) => g.key)).toContain("black-dress");
  });
  it("hypothetical items carry a gap: id", () => {
    expect(archetypeItem(ARCHETYPES[0]).id).toBe(`gap:${ARCHETYPES[0].key}`);
  });
});

describe("performance", () => {
  it("handles 300 owned + 50 wishlist items quickly", () => {
    const groups: [CategoryGroup, string][] = [["top", "shirt"], ["top", "t-shirt"], ["bottom", "trousers"], ["bottom", "jeans"], ["footwear", "loafers"], ["footwear", "sneakers"], ["outerwear", "blazer"], ["one_piece", "dress"], ["ethnic_top", "kurta"], ["ethnic_bottom", "churidar"], ["watch", "watch"], ["ethnic_set", "kurta set"]];
    const hexes = ["#F5F5F5", "#111111", "#1F2A44", "#8D8D8D", "#6B4428", "#9E1B24", "#2F6B3B", "#CFB58F"];
    const occ = ["casual", "office", "date", "party", "celebration", "wedding"];
    const gen = (prefix: string, n: number) =>
      Array.from({ length: n }, (_, i) => {
        const [g, c] = groups[i % groups.length];
        return mk(`${prefix}${i}`, g, c, 1 + (i % 5), hexes[i % hexes.length], "c", { occasions: [occ[i % occ.length], occ[(i + 2) % occ.length]] });
      });
    const owned = gen("o", 300), wish = gen("w", 50);
    const t0 = performance.now();
    const r = unlocksForMany(owned, wish);
    const ms = performance.now() - t0;
    expect(r.size).toBe(50);
    expect([...r.values()].some((u) => u.count > 0)).toBe(true);
    expect(ms).toBeLessThan(1000); // target ~200ms on a laptop; generous for CI
    const t1 = performance.now();
    archetypeGaps(owned, { limit: 5 });
    expect(performance.now() - t1).toBeLessThan(1000);
    console.info(`[gaps perf] wishlist ${ms.toFixed(0)}ms`);
  });
});
