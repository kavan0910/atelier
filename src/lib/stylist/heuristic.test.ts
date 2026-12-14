import { describe, expect, it } from "vitest";
import { composeHeuristic, completeLook } from "./heuristic";
import { finalizeLooks, pruneLook } from "./finalize";
import { filterCandidates, validateLook } from "./rules";
import { colorPairHarmony, hexToHsl, isNeutral, lookHarmony } from "./harmony";
import { PAIR_DELTAS, lookPairScore, orderedPair, pairDeltas, pairKey, toPairMap } from "./pairs";
import { WARDROBE, byId, weather } from "./evals/fixtures";
import type { StylistContext } from "./types";

const ctx: StylistContext = { date: "2026-11-28", occasion: "casual", weather: weather({ feelsLikeC: 18 }) };
const pool = filterCandidates(WARDROBE, ctx).candidates;
const poolMap = new Map(pool.map((p) => [p.id, p]));

describe("harmony", () => {
  it("parses hex", () => {
    expect(hexToHsl("#ff0000")).toMatchObject({ h: 0, s: 1 });
    expect(hexToHsl("#fff")).toMatchObject({ s: 0, l: 1 });
    expect(hexToHsl("nope")).toBeNull();
  });
  it("treats neutrals as going with everything", () => {
    expect(isNeutral({ name: "Navy", hex: "#1f2a44" })).toBe(true);
    expect(isNeutral({ name: "Emerald", hex: "#0f6b4f" })).toBe(false);
    expect(colorPairHarmony({ name: "Black", hex: "#000" }, { name: "Emerald", hex: "#0f6b4f" })).toBe(1);
  });
  it("prefers analogous/complementary over clashes", () => {
    const red = { name: "Red", hex: "#d62828" };
    const orange = { name: "Orange", hex: "#f77f00" };
    const green = { name: "Green", hex: "#2a9d8f" };
    const pink = { name: "Pink", hex: "#e85d9e" };
    expect(colorPairHarmony(red, orange)).toBeGreaterThan(colorPairHarmony(orange, pink));
    expect(colorPairHarmony(red, green)).toBeGreaterThan(0.5);
  });
  it("penalises multiple patterns", () => {
    const solid = { colors: [{ name: "White", hex: "#fff" }], pattern: "solid" };
    const stripe = { colors: [{ name: "White", hex: "#fff" }], pattern: "stripe" };
    expect(lookHarmony([solid, stripe])).toBeGreaterThan(lookHarmony([stripe, { ...stripe, pattern: "check" }]));
  });
});

describe("pairs", () => {
  it("orders pairs a < b", () => {
    expect(orderedPair("b", "a")).toEqual(["a", "b"]);
    expect(pairKey("z", "y")).toBe("y|z");
  });
  it("produces n·(n−1)/2 deltas per look with spec weights", () => {
    const d = pairDeltas(["c", "a", "b", "a"], "wore");
    expect(d).toEqual([
      { a: "a", b: "b", delta: 2 },
      { a: "a", b: "c", delta: 2 },
      { a: "b", b: "c", delta: 2 },
    ]);
    expect(PAIR_DELTAS).toEqual({ up: 1, wore: 2, down: -1.5, skip: -0.25 });
  });
  it("sums learned scores for a look", () => {
    const m = toPairMap([{ a: "a", b: "b", score: 2 }, { a: "b", b: "c", score: -1 }]);
    expect(lookPairScore(["c", "b", "a"], m)).toBe(1);
  });
});

describe("composeHeuristic", () => {
  it("returns three distinct, valid looks in tier order", () => {
    const looks = composeHeuristic(pool, ctx);
    expect(looks.map((l) => l.tier)).toEqual(["safe", "elevated", "wildcard"]);
    expect(new Set(looks.map((l) => [...l.itemIds].sort().join())).size).toBe(3);
    for (const l of looks) {
      expect(validateLook(l.itemIds, poolMap, ctx).valid).toBe(true);
      expect(l.reason.length).toBeGreaterThan(10);
      expect(l.reason).not.toMatch(/[—–→]/);
    }
  });
  it("is deterministic without a seed", () => {
    expect(composeHeuristic(pool, ctx)).toEqual(composeHeuristic(pool, ctx));
  });
  it("avoids repeating excluded looks on reshuffle", () => {
    const first = composeHeuristic(pool, ctx);
    const second = composeHeuristic(pool, ctx, { exclude: first.map((l) => l.itemIds), seed: "r1" });
    const firstKeys = new Set(first.map((l) => [...l.itemIds].sort().join()));
    for (const l of second) expect(firstKeys.has([...l.itemIds].sort().join())).toBe(false);
  });
  it("reshuffle still fills all three tiers (no exact repeat swallowed by finalize)", () => {
    for (const occasion of ["casual", "office", "party", "festive"]) {
      const c: StylistContext = { ...ctx, occasion };
      const p = filterCandidates(WARDROBE, c).candidates;
      const first = finalizeLooks(composeHeuristic(p, c), p, c).looks;
      if (first.length < 3) continue;
      const exclude = first.map((l) => l.itemIds);
      for (let i = 0; i < 40; i++) {
        const opts = { exclude, seed: `batch_${i}` };
        expect(finalizeLooks(composeHeuristic(p, c, opts), p, c, opts).looks, `${occasion} seed ${i}`).toHaveLength(3);
      }
    }
  });
  it("learns: a strongly liked pair surfaces in the Safe look", () => {
    const pairScores = toPairMap([{ a: "linen-shirt", b: "shorts-stone", score: 12 }].map((r) => ({ ...r })));
    const hot: StylistContext = { ...ctx, weather: weather({ feelsLikeC: 30 }) };
    const p = filterCandidates(WARDROBE, hot).candidates;
    const safe = composeHeuristic(p, hot, { pairScores })[0];
    expect(safe.itemIds).toEqual(expect.arrayContaining(["linen-shirt", "shorts-stone"]));
  });
  it("returns nothing when no base can be made", () => {
    expect(composeHeuristic([byId("tee-white"), byId("sneakers-white")], ctx)).toEqual([]);
  });
  it("returns fewer looks rather than duplicates for a tiny wardrobe", () => {
    const tiny = [byId("tee-white"), byId("jeans-indigo"), byId("sneakers-white")];
    const looks = composeHeuristic(tiny, ctx);
    expect(looks).toHaveLength(1);
  });
});

describe("repair / finalize", () => {
  it("pruneLook drops unknowns, duplicates and slot conflicts", () => {
    expect(pruneLook(["ghost", "tee-white", "tee-navy", "jeans-indigo", "tee-white", "sneakers-white"], poolMap)).toEqual([
      "tee-white",
      "jeans-indigo",
      "sneakers-white",
    ]);
  });
  it("completeLook fills missing slots", () => {
    const ids = completeLook(["tee-white"], pool, ctx);
    expect(ids).not.toBeNull();
    expect(validateLook(ids!, poolMap, ctx).valid).toBe(true);
  });
  it("keeps valid model looks and their reasons", () => {
    const proposed = [
      { tier: "safe" as const, itemIds: ["tee-white", "jeans-indigo", "sneakers-white"], reason: "Model reason." },
    ];
    const r = finalizeLooks(proposed, pool, ctx);
    expect(r.looks[0]).toEqual(proposed[0]);
    expect(r.looks).toHaveLength(3); // other tiers filled by the heuristic
    expect(r.replaced).toBe(2);
  });
  it("repairs a hallucinated or incomplete look and never returns unknown items", () => {
    const proposed = [
      { tier: "safe" as const, itemIds: ["tee-white", "jeans-indigo", "ghost-shoe"], reason: "x" },
      { tier: "elevated" as const, itemIds: ["sherwani-maroon"], reason: "y" }, // filtered out for casual
      { tier: "wildcard" as const, itemIds: ["tee-white", "jeans-indigo", "sneakers-white"], reason: "dup" },
    ];
    const r = finalizeLooks(proposed, pool, ctx);
    for (const l of r.looks) {
      expect(l.itemIds.every((id) => poolMap.has(id))).toBe(true);
      expect(validateLook(l.itemIds, poolMap, ctx).valid).toBe(true);
    }
    expect(new Set(r.looks.map((l) => [...l.itemIds].sort().join())).size).toBe(r.looks.length);
    expect(r.repaired).toBeGreaterThanOrEqual(1);
  });
});
