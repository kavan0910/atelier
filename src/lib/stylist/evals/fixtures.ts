/** Demo-wardrobe-like fixtures shared by unit tests and the stylist eval set. */
import type { StylistItem, Weather } from "../types";

let n = 0;
export function item(p: Partial<StylistItem> & Pick<StylistItem, "categoryGroup" | "category">): StylistItem {
  n++;
  return {
    id: p.id ?? `it${n}`,
    name: p.name ?? p.category,
    colors: [{ name: "Black", hex: "#111111" }],
    pattern: "solid",
    fabric: "cotton",
    warmth: 3,
    formality: 3,
    occasions: [],
    laundry: "clean",
    wornAt: null,
    wearCount: 0,
    cooldownDays: null,
    ...p,
  };
}

const c = (name: string, hex: string) => [{ name, hex }];

/** A mixed Western + Indian wardrobe (ids are stable, readable strings). */
export const WARDROBE: StylistItem[] = [
  // tops
  item({ id: "tee-white", categoryGroup: "top", category: "t-shirt", name: "White tee", colors: c("White", "#f5f5f5"), warmth: 1, formality: 1 }),
  item({ id: "tee-navy", categoryGroup: "top", category: "t-shirt", name: "Navy tee", colors: c("Navy", "#1f2a44"), warmth: 1, formality: 1 }),
  item({ id: "oxford-blue", categoryGroup: "top", category: "shirt", subcategory: "oxford", name: "Blue oxford shirt", colors: c("Light blue", "#a9c4e8"), warmth: 2, formality: 3, occasions: ["office"] }),
  item({ id: "shirt-white", categoryGroup: "top", category: "shirt", name: "White dress shirt", colors: c("White", "#ffffff"), warmth: 2, formality: 4, occasions: ["office", "formal"] }),
  item({ id: "knit-rust", categoryGroup: "top", category: "sweater", name: "Rust merino sweater", colors: c("Rust", "#b7472a"), fabric: "merino", warmth: 4, formality: 3 }),
  item({ id: "linen-shirt", categoryGroup: "top", category: "shirt", name: "Linen shirt", colors: c("Sage", "#9caf88"), fabric: "linen", warmth: 1, formality: 2 }),
  item({ id: "polo-green", categoryGroup: "top", category: "polo", name: "Emerald polo", colors: c("Emerald", "#0f6b4f"), warmth: 2, formality: 2 }),
  // bottoms
  item({ id: "jeans-indigo", categoryGroup: "bottom", category: "jeans", name: "Indigo jeans", colors: c("Indigo", "#2c3e66"), fabric: "denim", warmth: 3, formality: 2 }),
  item({ id: "chinos-khaki", categoryGroup: "bottom", category: "chinos", name: "Khaki chinos", colors: c("Khaki", "#c3b091"), warmth: 2, formality: 3, occasions: ["office"] }),
  item({ id: "trousers-charcoal", categoryGroup: "bottom", category: "trousers", name: "Charcoal trousers", colors: c("Charcoal", "#36454f"), fabric: "wool", warmth: 3, formality: 4, occasions: ["office", "formal"] }),
  item({ id: "shorts-stone", categoryGroup: "bottom", category: "shorts", name: "Stone shorts", colors: c("Stone", "#d6cfc4"), warmth: 1, formality: 1 }),
  // outerwear
  item({ id: "blazer-navy", categoryGroup: "outerwear", category: "blazer", name: "Navy blazer", colors: c("Navy", "#1c2541"), fabric: "wool", warmth: 3, formality: 4 }),
  item({ id: "coat-camel", categoryGroup: "outerwear", category: "coat", name: "Camel overcoat", colors: c("Camel", "#c19a6b"), fabric: "wool", warmth: 5, formality: 4 }),
  item({ id: "jacket-suede", categoryGroup: "outerwear", category: "jacket", name: "Suede jacket", colors: c("Tan", "#a67b5b"), fabric: "suede", warmth: 3, formality: 3 }),
  item({ id: "rain-shell", categoryGroup: "outerwear", category: "rain jacket", name: "Olive rain shell", colors: c("Olive", "#556b2f"), fabric: "nylon", warmth: 2, formality: 2 }),
  // footwear
  item({ id: "sneakers-white", categoryGroup: "footwear", category: "sneakers", name: "White sneakers", colors: c("White", "#fafafa"), formality: 2 }),
  item({ id: "derby-brown", categoryGroup: "footwear", category: "derby shoes", name: "Brown derbies", colors: c("Brown", "#5c3a21"), fabric: "leather", formality: 4 }),
  item({ id: "loafers-suede", categoryGroup: "footwear", category: "loafers", name: "Suede loafers", colors: c("Tan", "#b08a63"), fabric: "suede", formality: 3 }),
  item({ id: "sandals", categoryGroup: "footwear", category: "sandals", name: "Leather sandals", colors: c("Brown", "#6b4423"), fabric: "leather", formality: 1 }),
  item({ id: "mojari-gold", categoryGroup: "footwear", category: "mojari", name: "Gold mojari", colors: c("Gold", "#c9a227"), formality: 4, occasions: ["wedding", "festive"] }),
  item({ id: "trainers", categoryGroup: "footwear", category: "running shoes", name: "Running trainers", colors: c("Grey", "#888888"), formality: 1, occasions: ["gym"] }),
  // ethnic
  item({ id: "kurta-ivory", categoryGroup: "ethnic_top", category: "kurta", subcategory: "chikankari", name: "Ivory chikankari kurta", colors: c("Ivory", "#f4efe6"), warmth: 2, formality: 4, occasions: ["festive"] }),
  item({ id: "churidar-white", categoryGroup: "ethnic_bottom", category: "churidar", name: "White churidar", colors: c("White", "#fbfbf8"), warmth: 2, formality: 4 }),
  item({ id: "sherwani-maroon", categoryGroup: "ethnic_set", category: "sherwani", name: "Maroon zardozi sherwani", colors: c("Maroon", "#6d1a2a"), fabric: "silk", warmth: 4, formality: 5, occasions: ["wedding"] }),
  item({ id: "kurta-cotton-blue", categoryGroup: "ethnic_top", category: "kurta", name: "Indigo block-print kurta", colors: c("Indigo", "#2e3f7f"), pattern: "block print", warmth: 1, formality: 2 }),
  // activewear
  item({ id: "gym-tee", categoryGroup: "activewear", category: "training tee", name: "Dri-fit tee", colors: c("Black", "#151515"), warmth: 1, formality: 1, occasions: ["gym"] }),
  item({ id: "gym-shorts", categoryGroup: "activewear", category: "running shorts", name: "Running shorts", colors: c("Grey", "#555555"), warmth: 1, formality: 1, occasions: ["gym"] }),
  // accessories
  item({ id: "watch-steel", categoryGroup: "watch", category: "watch", name: "Steel watch", colors: c("Silver", "#c0c0c0"), metalTone: "silver", formality: 3 }),
  item({ id: "belt-brown", categoryGroup: "accessory", category: "belt", name: "Brown belt", colors: c("Brown", "#5c3a21"), formality: 3 }),
  item({ id: "pocket-square", categoryGroup: "accessory", category: "pocket square", name: "Emerald pocket square", colors: c("Emerald", "#0f6b4f"), formality: 4, statementLevel: 3 }),
  item({ id: "bag-tote", categoryGroup: "bag", category: "tote", name: "Canvas tote", colors: c("Ecru", "#e8e0cf"), formality: 2 }),
];

export const byId = (id: string) => {
  const it = WARDROBE.find((w) => w.id === id);
  if (!it) throw new Error(`fixture ${id} missing`);
  return it;
};

export function weather(p: Partial<Weather> = {}): Weather {
  return {
    tempC: 20,
    feelsLikeC: 20,
    minC: 15,
    maxC: 24,
    precipitationProb: 0,
    code: 1,
    isDay: true,
    windKph: 8,
    ...p,
  };
}
