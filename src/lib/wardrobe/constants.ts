/**
 * Client-safe wardrobe vocabulary and pure rules. No server imports here: this module is used by
 * client components, server code, the seed script and unit tests alike.
 */
import { CATEGORY_GROUPS, type CategoryGroup, type LaundryState, type ItemStatus } from "../db/schema";

export { CATEGORY_GROUPS };
export type { CategoryGroup, LaundryState, ItemStatus };

export const GROUP_LABELS: Record<CategoryGroup, string> = {
  top: "Tops",
  bottom: "Bottoms",
  one_piece: "Dresses & one-pieces",
  outerwear: "Outerwear",
  ethnic_top: "Ethnic tops",
  ethnic_bottom: "Ethnic bottoms",
  ethnic_set: "Ethnic sets",
  drape: "Sarees & drapes",
  footwear: "Footwear",
  accessory: "Accessories",
  jewellery: "Jewellery",
  watch: "Watches",
  bag: "Bags",
  activewear: "Activewear",
};

/** Groups everyone sees, Western-first (filters, editor, manual add). Ethnic groups are added by `visibleGroups`. */
export const CORE_GROUPS: readonly CategoryGroup[] = [
  "top", "bottom", "one_piece", "outerwear", "footwear", "accessory", "bag", "jewellery", "watch", "activewear",
];
/** Indian-wear groups, shown only when owned or when "Include Indian wear" is on. */
export const INDIAN_WEAR_GROUPS: readonly CategoryGroup[] = ["ethnic_top", "ethnic_bottom", "ethnic_set", "drape"];

/**
 * Category groups to offer: the Western core plus any group the owner already has, plus the Indian-wear groups when
 * Indian wear is on. Order is Western-first and stable.
 */
export function visibleGroups(owned: Iterable<CategoryGroup>, indianWear: boolean): CategoryGroup[] {
  const have = new Set(owned);
  const out = [...CORE_GROUPS];
  for (const g of INDIAN_WEAR_GROUPS) if (indianWear || have.has(g)) out.push(g);
  return out;
}

/** Suggested categories per group (free text is still allowed). Western first; Indian names stay for accuracy. */
export const CATEGORY_SUGGESTIONS: Record<CategoryGroup, string[]> = {
  top: ["t-shirt", "shirt", "oxford shirt", "sweater", "merino knit", "turtleneck", "polo", "hoodie", "blouse", "henley", "tank top", "crop top"],
  bottom: ["jeans", "trousers", "chinos", "skirt", "shorts", "joggers", "cargo pants"],
  one_piece: ["dress", "jumpsuit", "co-ord", "romper"],
  outerwear: ["coat", "parka", "puffer", "wool overcoat", "trench coat", "blazer", "jacket", "denim jacket", "bomber", "cardigan", "rain shell"],
  ethnic_top: ["kurta", "short kurta", "kurti", "sherwani", "bandhgala", "nehru jacket", "anarkali", "angrakha", "achkan", "pathani", "choli", "saree blouse"],
  ethnic_bottom: ["churidar", "pyjama", "dhoti", "salwar", "palazzo", "patiala", "lehenga skirt", "sharara", "garara"],
  ethnic_set: ["kurta set", "lehenga set", "sherwani set", "salwar suit", "anarkali set", "sharara set"],
  drape: ["saree", "dupatta", "stole", "shawl", "pocket square"],
  footwear: ["sneakers", "chelsea boots", "winter boots", "loafers", "oxfords", "derbies", "boots", "heels", "flats", "sandals", "slides", "juttis", "mojaris", "kolhapuris"],
  accessory: ["scarf", "beanie", "gloves", "belt", "sunglasses", "tie", "cap", "hat", "cufflinks", "brooch", "safa / pagdi"],
  jewellery: ["necklace", "earrings", "ring", "bracelet", "chain", "bangles", "jhumkas", "maang tikka", "kada"],
  watch: ["watch", "smartwatch"],
  bag: ["tote", "backpack", "crossbody", "briefcase", "clutch", "duffel", "potli"],
  activewear: ["running tee", "track pants", "leggings", "sports bra", "gym shorts", "track jacket", "base layer"],
};

/** Indian category names that sit in Western groups (kept for accuracy, listed last; hidden when Indian wear is off). */
export const INDIAN_CATEGORY_NAMES: ReadonlySet<string> = new Set([
  "juttis", "mojaris", "kolhapuris", "safa / pagdi", "jhumkas", "maang tikka", "kada", "potli",
]);

/** Category suggestions for a group, without the Indian names when Indian wear is off. */
export function categorySuggestions(group: CategoryGroup, indianWear: boolean): string[] {
  const all = CATEGORY_SUGGESTIONS[group];
  return indianWear ? all : all.filter((c) => !INDIAN_CATEGORY_NAMES.has(c));
}

export const SEASONS = ["spring", "summer", "monsoon", "autumn", "winter"] as const;
/** Seasons offered in the editor. "monsoon" stays valid for stored items but is only offered with Indian wear on. */
export const CORE_SEASONS = ["spring", "summer", "autumn", "winter"] as const;
/** Occasion tags for items. Western-first; `festive`/`puja` are Indian extras (legacy items still carry them). */
export const OCCASIONS = [
  "casual", "work", "date", "party", "celebration", "wedding", "formal", "travel", "gym", "lounge", "outdoor", "festive", "puja",
] as const;
export const CORE_OCCASIONS = ["casual", "work", "date", "party", "celebration", "wedding", "formal", "travel", "gym", "lounge", "outdoor"] as const;
export const INDIAN_OCCASIONS = ["festive", "puja"] as const;
export const PATTERNS = [
  "solid", "stripe", "check", "plaid", "herringbone", "houndstooth", "cable knit", "floral", "geometric", "polka dot",
  "abstract", "graphic", "camouflage", "animal", "textured", "paisley", "block print", "ikat", "bandhani", "leheriya",
] as const;
export const FITS = ["slim", "regular", "relaxed", "oversized", "tailored", "skinny", "straight", "wide", "flared"] as const;
/** Embellishment vocabulary: the general terms first, then Indian craft names (offered under "More"). */
export const CORE_EMBELLISHMENTS = ["sequins", "beadwork", "threadwork", "stonework", "embroidery"] as const;
export const INDIAN_EMBELLISHMENTS = [
  "zari", "zardozi", "chikankari", "mirror work", "gota patti", "resham", "aari", "kantha",
  "phulkari", "block print", "bandhani", "kalamkari",
] as const;
export const EMBELLISHMENTS = [...CORE_EMBELLISHMENTS, ...INDIAN_EMBELLISHMENTS] as const;
export const METAL_TONES = ["gold", "silver", "rose_gold", "mixed"] as const;
export const LAUNDRY_STATES: LaundryState[] = ["clean", "worn", "laundry"];

/** Groups that need washing after a single wear. Others go back on the rail clean. */
export const WASH_AFTER_WEAR: ReadonlySet<CategoryGroup> = new Set<CategoryGroup>([
  "top", "bottom", "one_piece", "ethnic_top", "ethnic_bottom", "ethnic_set", "activewear",
]);

/** Laundry state an item moves to after it is worn once. */
export function laundryAfterWear(group: CategoryGroup): LaundryState {
  return WASH_AFTER_WEAR.has(group) ? "laundry" : "clean";
}

/** Groups that carry metal tone / statement level. */
export const ACCESSORY_GROUPS: ReadonlySet<CategoryGroup> = new Set<CategoryGroup>(["accessory", "jewellery", "watch", "bag"]);
/** Groups where Indian embellishment is meaningful (same as INDIAN_WEAR_GROUPS). */
export const ETHNIC_GROUPS: ReadonlySet<CategoryGroup> = new Set<CategoryGroup>(["ethnic_top", "ethnic_bottom", "ethnic_set", "drape"]);

export function isCategoryGroup(v: unknown): v is CategoryGroup {
  return typeof v === "string" && (CATEGORY_GROUPS as readonly string[]).includes(v);
}

/** Browser URL for a stored image path. Demo items use `/demo/...`; user files are served by /api/files. */
/**
 * URL of a stored file. With `width`, a stored photo comes back as a screen-sized WebP (320, 640 or 960 px wide)
 * instead of the full-size original, which loads far faster.
 */
export function imageUrl(stored: string | null | undefined, width?: number): string | null {
  if (!stored) return null;
  if (stored.startsWith("/") || /^https?:\/\//.test(stored)) return stored;
  const url = `/api/files/${stored.split("/").map(encodeURIComponent).join("/")}`;
  return width && /\.(png|jpe?g|webp)$/i.test(stored) ? `${url}?w=${width}` : url;
}

/** Cost per wear: price ÷ max(wearCount, 1). */
export function costPerWear(price: number | null | undefined, wearCount: number): number | null {
  if (price == null || !Number.isFinite(price)) return null;
  return price / Math.max(wearCount, 1);
}

/** Home currency when nothing else says otherwise. */
export const DEFAULT_CURRENCY = "CAD";

export function formatMoney(amount: number | null | undefined, currency: string | null | undefined): string {
  if (amount == null) return "—";
  try {
    return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-CA", {
      style: "currency",
      currency: currency || DEFAULT_CURRENCY,
      maximumFractionDigits: amount < 100 ? 2 : 0,
    }).format(amount);
  } catch {
    return `${currency ?? ""} ${amount.toFixed(0)}`.trim();
  }
}

export const STATUS_LABELS: Record<ItemStatus, string> = {
  pending_review: "To review",
  owned: "Owned",
  wishlist: "Wishlist",
  archived: "Archived",
};

/** Only allow same-site relative return paths (prevents open redirects via ?next=). */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null;
  return next;
}
