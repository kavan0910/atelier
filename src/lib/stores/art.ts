/**
 * A garment illustration for a store pick whose photo couldn't be read (the store blocks page reads).
 * Pure and client-safe: reuses the demo wardrobe's garment drawings.
 */
import { garmentSvg, type Shape } from "@/lib/wardrobe/demo-art";

const RULES: [RegExp, Shape][] = [
  [/saree|sari/, "saree"],
  [/lehenga/, "lehenga"],
  [/anarkali/, "anarkali"],
  [/dupatta|stole|scarf/, "dupatta"],
  [/sherwani|achkan/, "sherwani"],
  [/nehru|waistcoat|vest/, "nehru"],
  [/bandhgala|jodhpuri/, "bandhgala"],
  [/kurta|kurti/, "kurta"],
  [/blazer|coat|jacket|trench|overcoat|parka|suit/, "blazer"],
  [/hoodie|sweatshirt/, "hoodie"],
  [/sweater|cardigan|pullover|jumper|knit/, "sweater"],
  [/polo/, "polo"],
  [/shirt|overshirt|blouse/, "shirt"],
  [/t-?shirt|tee|top|tank/, "tshirt"],
  [/jean|denim/, "jeans"],
  [/jogger|track/, "joggers"],
  [/short/, "shorts"],
  [/churidar|legging/, "churidar"],
  [/trouser|pant|chino|slack/, "trousers"],
  [/dress|gown|jumpsuit/, "dress"],
  [/sneaker|trainer|running/, "sneakers"],
  [/loafer|moccasin|derby|oxford|brogue/, "loafers"],
  [/boot/, "boots"],
  [/jutti/, "juttis"],
  [/mojari|kolhapuri|sandal|slipper/, "mojaris"],
  [/watch/, "watch"],
  [/belt/, "belt"],
  [/sunglass|eyewear/, "sunglasses"],
  [/earring|jhumka|necklace|jewel/, "jhumkas"],
  [/potli|clutch/, "potli"],
  [/bag|tote|backpack/, "tote"],
];

const BY_GROUP: Record<string, Shape> = {
  top: "shirt",
  bottom: "trousers",
  outerwear: "blazer",
  footwear: "loafers",
  one_piece: "dress",
  ethnic_top: "kurta",
  ethnic_bottom: "churidar",
  ethnic_set: "kurta",
  drape: "saree",
  activewear: "joggers",
  accessory: "belt",
  jewellery: "jhumkas",
  watch: "watch",
  bag: "tote",
};

export function shapeFor(text: string, categoryGroup?: string | null): Shape {
  const t = text.toLowerCase();
  for (const [re, shape] of RULES) if (re.test(t)) return shape;
  return BY_GROUP[categoryGroup ?? ""] ?? "shirt";
}

/** data: URL of an SVG drawing of this kind of garment in its colour. */
export function pickArtUrl(p: { name: string; category: string; categoryGroup?: string | null; colors: { hex?: string | null }[] }): string {
  const hex = p.colors.find((c) => c.hex && /^#[0-9a-f]{6}$/i.test(c.hex))?.hex ?? "#8a7d6b";
  const svg = garmentSvg({ shape: shapeFor(`${p.category} ${p.name}`, p.categoryGroup), main: hex });
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
