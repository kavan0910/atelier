import { describe, expect, it } from "vitest";
import {
  canComposeLook,
  cooldownDaysFor,
  daysBetween,
  filterCandidates,
  isRainy,
  isRested,
  lastWornOn,
  needsOuterwear,
  normalizeOccasion,
  passesSeenBy,
  seenByConflicts,
  seenByExempt,
  normalizeAttendee,
  rejectReasons,
  slotOf,
  tempBand,
  validateLook,
  FESTIVE_COOLDOWN,
  OCCASIONS,
  OCCASION_KEYS,
  occasionRule,
} from "./rules";
import { WARDROBE, byId, item, weather } from "./evals/fixtures";
import type { StylistContext, StylistItem } from "./types";

const ctx = (p: Partial<StylistContext> = {}): StylistContext => ({ date: "2026-11-28", occasion: "casual", ...p });
const pool = (items: StylistItem[]) => new Map(items.map((i) => [i.id, i]));

describe("normalizeOccasion", () => {
  it("passes through known keys, case-insensitively", () => {
    expect(normalizeOccasion("Office")).toBe("office");
    expect(normalizeOccasion("WEDDING")).toBe("wedding");
  });
  it("maps free text via keywords", () => {
    expect(normalizeOccasion("cousin's sangeet")).toBe("wedding");
    expect(normalizeOccasion("Diwali dinner at home")).toBe("celebration");
    expect(normalizeOccasion("Christmas Eve")).toBe("celebration");
    expect(normalizeOccasion("client presentation")).toBe("office");
    expect(normalizeOccasion("morning yoga")).toBe("gym");
    expect(normalizeOccasion("flight to Toronto")).toBe("travel");
    expect(normalizeOccasion("black tie gala")).toBe("formal");
  });
  it("defaults unknown text to casual", () => {
    expect(normalizeOccasion("something unusual")).toBe("casual");
  });
});

describe("slotOf", () => {
  it("maps category groups to slots", () => {
    expect(slotOf(byId("tee-white"))).toBe("top");
    expect(slotOf(byId("kurta-ivory"))).toBe("top");
    expect(slotOf(byId("churidar-white"))).toBe("bottom");
    expect(slotOf(byId("sherwani-maroon"))).toBe("full");
    expect(slotOf(byId("blazer-navy"))).toBe("outerwear");
    expect(slotOf(byId("watch-steel"))).toBe("accessory");
    expect(slotOf(byId("bag-tote"))).toBe("accessory");
  });
  it("treats saree as a full base but dupatta as a layer", () => {
    expect(slotOf(item({ categoryGroup: "drape", category: "saree" }))).toBe("full");
    expect(slotOf(item({ categoryGroup: "drape", category: "dupatta" }))).toBe("layer");
  });
  it("splits activewear by keyword", () => {
    expect(slotOf(byId("gym-shorts"))).toBe("bottom");
    expect(slotOf(byId("gym-tee"))).toBe("top");
    expect(slotOf(item({ categoryGroup: "activewear", category: "leggings" }))).toBe("bottom");
    expect(slotOf(item({ categoryGroup: "activewear", category: "tracksuit" }))).toBe("full");
  });
});

describe("dates", () => {
  it("counts whole days", () => {
    expect(daysBetween("2026-11-24", "2026-11-28")).toBe(4);
    expect(daysBetween("2026-02-28", "2026-03-01")).toBe(1);
    expect(daysBetween("2026-11-28", "2026-11-28")).toBe(0);
  });
});

describe("cooldown", () => {
  it("uses per-type defaults from the spec", () => {
    expect(cooldownDaysFor(byId("tee-white"))).toBe(4);
    expect(cooldownDaysFor(byId("jeans-indigo"))).toBe(2);
    expect(cooldownDaysFor(byId("blazer-navy"))).toBe(0);
    expect(cooldownDaysFor(byId("sneakers-white"))).toBe(0);
    expect(cooldownDaysFor(byId("watch-steel"))).toBe(0);
  });
  it("gives festive garments 30 days (formality 5 or wedding/festive tag)", () => {
    expect(cooldownDaysFor(byId("sherwani-maroon"))).toBe(FESTIVE_COOLDOWN);
    expect(cooldownDaysFor(byId("kurta-ivory"))).toBe(FESTIVE_COOLDOWN); // tagged festive
    // festive shoes/accessories are not festive-cooled
    expect(cooldownDaysFor(byId("mojari-gold"))).toBe(0);
  });
  it("honours per-item override first, then user group override", () => {
    expect(cooldownDaysFor({ ...byId("tee-white"), cooldownDays: 1 })).toBe(1);
    expect(cooldownDaysFor({ ...byId("sherwani-maroon"), cooldownDays: 7 })).toBe(7);
    expect(cooldownDaysFor(byId("tee-white"), { top: 10 })).toBe(10);
    expect(cooldownDaysFor(byId("jeans-indigo"), { top: 10 })).toBe(2);
    expect(cooldownDaysFor(byId("sherwani-maroon"), { ethnic_set: 2 })).toBe(FESTIVE_COOLDOWN);
  });
  it("finds the latest wear from the wear log and wornAt", () => {
    const tee = byId("tee-white");
    expect(lastWornOn(tee, [])).toBeNull();
    expect(
      lastWornOn(tee, [
        { itemIds: ["tee-white"], wornOn: "2026-11-20" },
        { itemIds: ["tee-white", "x"], wornOn: "2026-11-25" },
        { itemIds: ["other"], wornOn: "2026-11-27" },
      ]),
    ).toBe("2026-11-25");
    const noon = new Date(2026, 10, 26, 12).getTime(); // local 26 Nov
    expect(lastWornOn({ ...tee, wornAt: noon }, [{ itemIds: ["tee-white"], wornOn: "2026-11-20" }])).toBe("2026-11-26");
  });
  it("rests a top for exactly 4 days", () => {
    const tee = byId("tee-white");
    const wore = (d: string) => [{ itemIds: [tee.id], wornOn: d }];
    expect(isRested(tee, "2026-11-28", wore("2026-11-25"))).toBe(false); // 3 days
    expect(isRested(tee, "2026-11-28", wore("2026-11-24"))).toBe(true); // 4 days
  });
  it("never rests zero-cooldown items", () => {
    expect(isRested(byId("sneakers-white"), "2026-11-28", [{ itemIds: ["sneakers-white"], wornOn: "2026-11-28" }])).toBe(true);
  });
});

describe("weather helpers", () => {
  it("bands feels-like temperature", () => {
    expect(tempBand(32)).toBe("hot");
    expect(tempBand(28)).toBe("hot");
    expect(tempBand(24)).toBe("warm");
    expect(tempBand(18)).toBe("mild");
    expect(tempBand(10)).toBe("cool");
    expect(tempBand(3)).toBe("cold");
    expect(tempBand(-5)).toBe("freezing");
  });
  it("detects rain by probability or WMO code", () => {
    expect(isRainy(weather({ precipitationProb: 60 }))).toBe(true);
    expect(isRainy(weather({ code: 63 }))).toBe(true);
    expect(isRainy(weather({ code: 95 }))).toBe(true);
    expect(isRainy(weather({ code: 3, precipitationProb: 20 }))).toBe(false);
  });
  it("requires outerwear below 12°C feels-like", () => {
    expect(needsOuterwear(ctx({ weather: weather({ feelsLikeC: 11 }) }))).toBe(true);
    expect(needsOuterwear(ctx({ weather: weather({ feelsLikeC: 12 }) }))).toBe(false);
    expect(needsOuterwear(ctx())).toBe(false);
  });
});

describe("rejectReasons", () => {
  it("rejects anything not clean", () => {
    expect(rejectReasons({ ...byId("tee-white"), laundry: "laundry" }, ctx())).toContain("not_clean");
    expect(rejectReasons({ ...byId("tee-white"), laundry: "worn" }, ctx())).toContain("not_clean");
  });
  it("rejects items on cooldown", () => {
    const r = rejectReasons(byId("tee-white"), ctx(), { wears: [{ itemIds: ["tee-white"], wornOn: "2026-11-27" }] });
    expect(r).toContain("cooldown");
  });
  it("applies user cooldown overrides", () => {
    const wears = [{ itemIds: ["tee-white"], wornOn: "2026-11-27" }];
    expect(rejectReasons(byId("tee-white"), ctx(), { wears, cooldownOverrides: { top: 0 } })).not.toContain("cooldown");
  });
  it("keeps heavy knits out of the heat and light tees out of the cold", () => {
    const hot = ctx({ weather: weather({ feelsLikeC: 31 }) });
    expect(rejectReasons(byId("knit-rust"), hot)).toContain("too_warm");
    expect(rejectReasons(byId("tee-white"), hot)).toEqual([]);
    const cold = ctx({ weather: weather({ feelsLikeC: 3 }) });
    expect(rejectReasons(byId("tee-white"), cold)).toContain("too_light");
    expect(rejectReasons(byId("knit-rust"), cold)).toEqual([]);
  });
  it("lets light bottoms through in the cold but not below freezing", () => {
    expect(rejectReasons(byId("chinos-khaki"), ctx({ weather: weather({ feelsLikeC: 5 }) }))).not.toContain("too_light");
    expect(rejectReasons(byId("chinos-khaki"), ctx({ weather: weather({ feelsLikeC: -4 }) }))).toContain("too_light");
  });
  it("drops outerwear when hot and requires warm outerwear when cold", () => {
    expect(rejectReasons(byId("blazer-navy"), ctx({ weather: weather({ feelsLikeC: 30 }) }))).toContain("no_outerwear_needed");
    expect(rejectReasons(byId("rain-shell"), ctx({ weather: weather({ feelsLikeC: -3 }) }))).toContain("too_light");
    expect(rejectReasons(byId("coat-camel"), ctx({ weather: weather({ feelsLikeC: -3 }) }))).toEqual([]);
    expect(rejectReasons(byId("coat-camel"), ctx({ weather: weather({ feelsLikeC: 24 }) }))).toContain("too_warm");
  });
  it("avoids suede, delicate shoes/outerwear and open shoes in rain", () => {
    const rain = ctx({ weather: weather({ precipitationProb: 80, code: 61 }) });
    expect(rejectReasons(byId("loafers-suede"), rain)).toContain("rain_unsafe");
    expect(rejectReasons(byId("jacket-suede"), rain)).toContain("rain_unsafe");
    expect(rejectReasons(byId("sandals"), rain)).toContain("rain_unsafe");
    expect(rejectReasons(byId("sneakers-white"), rain)).toEqual([]);
    // a silk garment isn't hard-excluded (wedding in the monsoon still needs silk)
    expect(rejectReasons(byId("sherwani-maroon"), { ...rain, occasion: "wedding" })).not.toContain("rain_unsafe");
  });
  it("keeps open shoes out of the cold", () => {
    expect(rejectReasons(byId("sandals"), ctx({ weather: weather({ feelsLikeC: 9 }) }))).toContain("open_shoes_cold");
  });
  it("skips weather filters when weather is unknown", () => {
    expect(rejectReasons(byId("coat-camel"), ctx({ occasion: "office" }))).toEqual([]);
  });

  it("enforces office formality", () => {
    const office = ctx({ occasion: "office" });
    expect(rejectReasons(byId("tee-white"), office)).toContain("formality");
    expect(rejectReasons(byId("shorts-stone"), office)).toContain("formality");
    expect(rejectReasons(byId("oxford-blue"), office)).toEqual([]);
    expect(rejectReasons(byId("sandals"), office)).toContain("formality");
    expect(rejectReasons(byId("sneakers-white"), office)).toEqual([]); // smart-casual ±1 for shoes
  });
  it("wedding allows Indian festive or formal Western only", () => {
    const wedding = ctx({ occasion: "wedding" });
    expect(rejectReasons(byId("sherwani-maroon"), wedding)).toEqual([]);
    expect(rejectReasons(byId("kurta-ivory"), wedding)).toEqual([]);
    expect(rejectReasons(byId("shirt-white"), wedding)).toEqual([]);
    expect(rejectReasons(byId("oxford-blue"), wedding)).toContain("formality");
    expect(rejectReasons(byId("kurta-cotton-blue"), wedding)).toContain("formality");
  });
  it("celebration takes smart Western (3+) and formality-3 ethnic, not casual pieces", () => {
    const celebration = ctx({ occasion: "celebration" });
    expect(rejectReasons(item({ categoryGroup: "ethnic_top", category: "kurta", formality: 3 }), celebration)).toEqual([]);
    expect(rejectReasons(byId("knit-rust"), celebration)).toEqual([]);
    expect(rejectReasons(byId("jeans-indigo"), celebration)).toContain("formality");
  });
  it("gym only allows activewear-ish clothing, trainers and a watch", () => {
    const gym = ctx({ occasion: "gym" });
    expect(rejectReasons(byId("gym-tee"), gym)).toEqual([]);
    expect(rejectReasons(byId("kurta-cotton-blue"), gym)).toContain("occasion_group");
    expect(rejectReasons(byId("trainers"), gym)).toEqual([]);
    expect(rejectReasons(byId("sandals"), gym)).toContain("occasion_group");
    expect(rejectReasons(byId("watch-steel"), gym)).toEqual([]);
    expect(rejectReasons(byId("pocket-square"), gym).length).toBeGreaterThan(0);
  });
  it("activewear is not allowed at the office", () => {
    expect(rejectReasons(byId("gym-tee"), ctx({ occasion: "office" }))).toContain("occasion_group");
  });
  it("seen-by passes when there is no wear history with those attendees", () => {
    expect(passesSeenBy(byId("tee-white"), ctx({ attendees: ["Asha"] }), {})).toBe(true);
    expect(rejectReasons(byId("tee-white"), ctx({ attendees: ["Asha"] }))).toEqual([]);
  });
});

describe("seen-by memory", () => {
  const wears = [
    { itemIds: ["tee-white", "jeans-indigo", "trainers"], wornOn: "2026-11-10", attendees: ["Asha Rao", "Vik"] },
    { itemIds: ["tee-navy"], wornOn: "2026-09-01", attendees: ["Asha Rao"] }, // 88 days ago
    { itemIds: ["polo-green"], wornOn: "2026-11-20", attendees: [] },
  ];

  it("rejects a garment worn in front of today's attendee within 45 days (case/space-insensitive)", () => {
    const c = ctx({ attendees: ["  asha   RAO "] });
    expect(passesSeenBy(byId("tee-white"), c, { wears })).toBe(false);
    expect(rejectReasons(byId("tee-white"), c, { wears })).toContain("seen_by");
    expect(seenByConflicts(byId("jeans-indigo"), c, wears)).toEqual(["asha rao"]);
  });

  it("ignores wears outside the window, other people, wears without attendees and future wears", () => {
    expect(passesSeenBy(byId("tee-navy"), ctx({ attendees: ["Asha Rao"] }), { wears })).toBe(true);
    expect(passesSeenBy(byId("tee-navy"), ctx({ attendees: ["Asha Rao"] }), { wears, seenByDays: 90 })).toBe(false);
    expect(passesSeenBy(byId("tee-white"), ctx({ attendees: ["Meera"] }), { wears })).toBe(true);
    expect(passesSeenBy(byId("polo-green"), ctx({ attendees: ["Asha Rao"] }), { wears })).toBe(true);
    expect(passesSeenBy(byId("tee-white"), ctx({ date: "2026-11-01", attendees: ["Vik"] }), { wears })).toBe(true);
    expect(passesSeenBy(byId("tee-white"), ctx({ attendees: [] }), { wears })).toBe(true);
  });

  it("exempts shoes and accessories", () => {
    expect(seenByExempt(byId("trainers"))).toBe(true);
    expect(passesSeenBy(byId("trainers"), ctx({ attendees: ["Vik"] }), { wears })).toBe(true);
  });

  it("filterCandidates excludes seen items when alternatives exist", () => {
    const r = filterCandidates(WARDROBE, ctx({ attendees: ["Vik"] }), { wears });
    const ids = r.candidates.map((i) => i.id);
    expect(ids).not.toContain("tee-white");
    expect(ids).not.toContain("jeans-indigo");
    expect(ids).toContain("trainers");
    expect(r.seenByRelaxed).toEqual([]);
    expect(normalizeAttendee("mailto:Vik@Example.com")).toBe("vik@example.com");
  });

  it("re-admits seen items (flagged) when the wardrobe is too small to dress otherwise", () => {
    const tiny = ["tee-white", "jeans-indigo", "trainers"].map(byId);
    const auto = filterCandidates(tiny, ctx({ attendees: ["Vik"] }), { wears });
    expect(auto.candidates.map((i) => i.id).sort()).toEqual(["jeans-indigo", "tee-white", "trainers"]);
    expect(auto.seenByRelaxed.sort()).toEqual(["jeans-indigo", "tee-white"]);
    expect(canComposeLook(auto.candidates)).toBe(true);
    const strict = filterCandidates(tiny, ctx({ attendees: ["Vik"] }), { wears, seenBy: "strict" });
    expect(strict.candidates.map((i) => i.id)).toEqual(["trainers"]);
    expect(strict.seenByRelaxed).toEqual([]);
  });
});

describe("filterCandidates", () => {
  it("partitions items and reports reasons", () => {
    const items = [byId("tee-white"), { ...byId("tee-navy"), laundry: "laundry" as const }];
    const r = filterCandidates(items, ctx());
    expect(r.candidates.map((i) => i.id)).toEqual(["tee-white"]);
    expect(r.rejected[0].item.id).toBe("tee-navy");
    expect(r.rejected[0].reasons).toEqual(["not_clean"]);
  });
  it("is deterministic for the whole fixture wardrobe", () => {
    const c = ctx({ occasion: "office", weather: weather({ feelsLikeC: 8, precipitationProb: 70 }) });
    const a = filterCandidates(WARDROBE, c).candidates.map((i) => i.id);
    const b = filterCandidates(WARDROBE, c).candidates.map((i) => i.id);
    expect(a).toEqual(b);
    expect(a).not.toContain("loafers-suede");
    expect(a).not.toContain("tee-white");
    expect(a).toContain("coat-camel");
  });
});

describe("validateLook", () => {
  const all = pool(WARDROBE);
  const mild = ctx({ weather: weather({ feelsLikeC: 18 }) });

  it("accepts top + bottom + footwear", () => {
    expect(validateLook(["tee-white", "jeans-indigo", "sneakers-white"], all, mild)).toEqual({ valid: true, errors: [] });
  });
  it("accepts a one-piece / ethnic set + footwear", () => {
    expect(validateLook(["sherwani-maroon", "mojari-gold"], all, mild).valid).toBe(true);
  });
  it("accepts ethnic top + ethnic bottom", () => {
    expect(validateLook(["kurta-ivory", "churidar-white", "mojari-gold"], all, mild).valid).toBe(true);
  });
  it("accepts a saree with an optional blouse, and alone", () => {
    const saree = item({ id: "saree", categoryGroup: "drape", category: "saree" });
    const blouse = item({ id: "blouse", categoryGroup: "ethnic_top", category: "blouse" });
    const p = pool([...WARDROBE, saree, blouse]);
    expect(validateLook(["saree", "mojari-gold"], p, mild).valid).toBe(true);
    expect(validateLook(["saree", "blouse", "mojari-gold"], p, mild).valid).toBe(true);
    expect(validateLook(["saree", "jeans-indigo", "mojari-gold"], p, mild).errors).toContainEqual({ code: "mixed_base" });
  });
  it("rejects missing footwear and incomplete base", () => {
    expect(validateLook(["tee-white", "jeans-indigo"], all, mild).errors).toContainEqual({ code: "no_footwear" });
    expect(validateLook(["tee-white", "sneakers-white"], all, mild).errors).toContainEqual({ code: "no_base" });
  });
  it("rejects mixing a one-piece with separates", () => {
    expect(validateLook(["sherwani-maroon", "jeans-indigo", "mojari-gold"], all, mild).errors).toContainEqual({ code: "mixed_base" });
  });
  it("rejects duplicate slots and duplicate ids", () => {
    const r = validateLook(["tee-white", "tee-navy", "jeans-indigo", "sneakers-white", "derby-brown"], all, mild);
    expect(r.errors).toContainEqual({ code: "duplicate_slot", slot: "top" });
    expect(r.errors).toContainEqual({ code: "duplicate_slot", slot: "footwear" });
    expect(validateLook(["tee-white", "tee-white", "jeans-indigo", "sneakers-white"], all, mild).errors).toContainEqual({
      code: "duplicate_item",
      itemId: "tee-white",
    });
  });
  it("rejects unknown (or filtered-out) items", () => {
    expect(validateLook(["ghost", "jeans-indigo", "sneakers-white", "tee-white"], all, mild).errors).toContainEqual({
      code: "unknown_item",
      itemId: "ghost",
    });
  });
  it("requires outerwear when cold, unless told the wardrobe has none", () => {
    const cold = ctx({ weather: weather({ feelsLikeC: 4 }) });
    const ids = ["knit-rust", "jeans-indigo", "sneakers-white"];
    expect(validateLook(ids, all, cold).errors).toContainEqual({ code: "needs_outerwear" });
    expect(validateLook([...ids, "coat-camel"], all, cold).valid).toBe(true);
    expect(validateLook(ids, all, cold, { requireOuterwear: false }).valid).toBe(true);
  });
  it("caps accessories and allows only one watch / bag", () => {
    const watch2 = item({ id: "watch2", categoryGroup: "watch", category: "watch" });
    const ring = item({ id: "ring", categoryGroup: "jewellery", category: "ring" });
    const p = pool([...WARDROBE, watch2, ring]);
    const base = ["tee-white", "jeans-indigo", "sneakers-white"];
    expect(validateLook([...base, "watch-steel", "belt-brown", "bag-tote"], p, mild).valid).toBe(true);
    expect(validateLook([...base, "watch-steel", "belt-brown", "bag-tote", "ring"], p, mild).errors).toContainEqual({
      code: "too_many_accessories",
    });
    expect(validateLook([...base, "watch-steel", "watch2"], p, mild).valid).toBe(false);
    expect(validateLook([...base, "watch-steel", "belt-brown"], p, mild, { maxAccessories: 1 }).valid).toBe(false);
  });
  it("allows one optional outerwear but not two", () => {
    const base = ["oxford-blue", "chinos-khaki", "derby-brown"];
    expect(validateLook([...base, "blazer-navy"], all, mild).valid).toBe(true);
    expect(validateLook([...base, "blazer-navy", "rain-shell"], all, mild).errors).toContainEqual({
      code: "duplicate_slot",
      slot: "outerwear",
    });
  });
});

describe("canComposeLook", () => {
  it("needs a base and shoes", () => {
    expect(canComposeLook([byId("tee-white"), byId("jeans-indigo")])).toBe(false);
    expect(canComposeLook([byId("tee-white"), byId("jeans-indigo"), byId("sneakers-white")])).toBe(true);
    expect(canComposeLook([byId("sherwani-maroon"), byId("mojari-gold")])).toBe(true);
  });
});

describe("occasion aliasing (festive → celebration)", () => {
  it("keeps the old festive key working for stored looks, events and items", () => {
    expect(normalizeOccasion("festive")).toBe("celebration");
    expect(normalizeOccasion("Festive")).toBe("celebration");
    expect(normalizeOccasion("Celebration")).toBe("celebration");
    expect(occasionRule("festive")).toBe(OCCASIONS.celebration);
    expect(OCCASIONS.celebration.label).toBe("Celebration");
    expect((OCCASION_KEYS as readonly string[]).includes("festive")).toBe(false);
  });
  it("orders the occasion keys Western-first", () => {
    expect(OCCASION_KEYS.slice(0, 8)).toEqual(["office", "casual", "date", "party", "celebration", "wedding", "gym", "travel"]);
  });
  it("still treats celebration-tagged garments as long-rest occasion pieces", () => {
    expect(cooldownDaysFor(item({ categoryGroup: "top", category: "shirt", formality: 3, occasions: ["celebration"] }))).toBe(FESTIVE_COOLDOWN);
  });
});

describe("Include Indian wear filter", () => {
  const kurta = item({ id: "k", categoryGroup: "ethnic_top", category: "kurta", formality: 4 });
  const saree = item({ id: "s", categoryGroup: "drape", category: "saree", formality: 5 });
  const juttis = item({ id: "j", categoryGroup: "footwear", category: "juttis", name: "Gold juttis", formality: 4 });
  const stole = item({ id: "st", categoryGroup: "drape", category: "stole", name: "Grey wool stole", formality: 3 });
  it("drops ethnic groups and Indian shoes when off", () => {
    const off = ctx({ occasion: "wedding", indianWear: false });
    for (const it of [kurta, saree, juttis]) expect(rejectReasons(it, off)).toContain("indian_wear_off");
    expect(rejectReasons(stole, off)).not.toContain("indian_wear_off");
    expect(rejectReasons(byId("shirt-white"), off)).toEqual([]);
  });
  it("keeps them when on (or when the caller doesn't say)", () => {
    for (const c of [ctx({ occasion: "wedding", indianWear: true }), ctx({ occasion: "wedding" })]) {
      expect(rejectReasons(kurta, c)).not.toContain("indian_wear_off");
      expect(rejectReasons(saree, c)).not.toContain("indian_wear_off");
    }
  });
  it("wedding with Indian wear off still composes from formal Western pieces", () => {
    const off = ctx({ occasion: "sangeet night", indianWear: false });
    const { candidates } = filterCandidates(WARDROBE, off);
    expect(candidates.some((c) => c.categoryGroup.startsWith("ethnic") || c.categoryGroup === "drape")).toBe(false);
    expect(candidates.every((c) => !["top", "bottom", "one_piece"].includes(c.categoryGroup) || c.formality >= 4)).toBe(true);
    expect(canComposeLook(candidates)).toBe(true);
  });
});
