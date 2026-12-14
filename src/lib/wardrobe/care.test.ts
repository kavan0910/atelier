import { describe, expect, it } from "vitest";
import { careAdvice, careKind, careProfile, isWearable } from "./care";

const it_ = (categoryGroup: Parameters<typeof careKind>[0]["categoryGroup"], category: string, name: string, fabric: string | null = null) => ({ categoryGroup, category, name, fabric });

describe("each kind of piece gets controls that fit it", () => {
  it("knows perfume wherever it was filed, and textiles from hard accessories", () => {
    expect(careKind(it_("accessory", "fragrance", "Stronger With You Intensely"))).toBe("fragrance");
    expect(careKind(it_("accessory", "accessory", "Mykonos Inception perfume bottle"))).toBe("fragrance");
    expect(careKind(it_("accessory", "beanie", "Charcoal rib beanie"))).toBe("textile");
    expect(careKind(it_("accessory", "belt", "Brown leather belt"))).toBe("hard");
    expect(careKind(it_("footwear", "sneakers", "New Balance 574"))).toBe("shoes");
    expect(careKind(it_("top", "polo", "Olive polo"))).toBe("garment");
  });
  it("clothes have laundry; shoes have a condition; perfume, watches and belts have no laundry at all", () => {
    expect(careProfile(it_("top", "polo", "Olive polo")).state).toMatchObject({ section: "Laundry", labels: { clean: "Clean", worn: "Worn", laundry: "In laundry" } });
    expect(careProfile(it_("footwear", "sneakers", "White sneakers")).state).toMatchObject({ section: "Condition", labels: { clean: "Ready", worn: "Needs a clean", laundry: "Being cleaned" }, reset: "Mark ready" });
    expect(careProfile(it_("outerwear", "jacket", "Camel overcoat")).state?.labels.laundry).toBe("At the cleaner's");
    expect(careProfile(it_("accessory", "beanie", "Beanie")).state?.section).toBe("Wash");
    for (const p of [it_("accessory", "fragrance", "Sauvage"), it_("watch", "watch", "Steel watch"), it_("jewellery", "earrings", "Jhumkas"), it_("bag", "tote", "Tote"), it_("accessory", "belt", "Belt")]) {
      expect(careProfile(p).state).toBeNull();
    }
  });
  it("shows the details that make sense: a scent for perfume (no colour, fabric or fit), material for shoes", () => {
    const perfume = careProfile(it_("accessory", "fragrance", "Sauvage"));
    expect(perfume.groupLabel).toBe("Fragrance");
    expect(perfume.details).toEqual({ material: null, fit: false, colour: false, scent: true });
    expect(perfume.editor).toMatchObject({ warmth: false, fit: false, fabric: null, pattern: false });
    expect(careProfile(it_("footwear", "boots", "Chelsea boots")).details.material).toBe("Material");
  });
  it("gives care advice for the thing itself", () => {
    expect(careAdvice(it_("accessory", "fragrance", "Sauvage"))).toBe("Keep cool and out of sunlight");
    expect(careAdvice(it_("footwear", "loafers", "Tan suede loafers"))).toBe("Brush, protect from rain");
    expect(careAdvice(it_("footwear", "oxfords", "Black oxfords"))).toBe("Wipe, polish, use shoe trees");
    expect(careAdvice(it_("watch", "watch", "Steel field watch"))).toBe("Service every 3 to 5 years");
    expect(careAdvice(it_("top", "shirt", "Linen shirt", "linen"))).toBe("Machine wash cold, line dry");
  });
  it("never puts a perfume in an outfit", () => {
    expect(isWearable(it_("accessory", "fragrance", "Sauvage"))).toBe(false);
    expect(isWearable(it_("accessory", "belt", "Belt"))).toBe(true);
  });
});
