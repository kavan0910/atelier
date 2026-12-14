/**
 * How each kind of piece behaves, so the app offers the right controls for it. Pure and client-safe.
 *
 *   clothes         Laundry: Clean / Worn / In laundry          details: fabric, wash care, fit
 *   outerwear       Cleaning: Ready / Needs a clean / At the cleaner's
 *   shoes           Condition: Ready / Needs a clean / Being cleaned   details: material, shoe care, fit
 *   caps, scarves…  Wash: Clean / Needs a wash / In the wash
 *   perfume         no laundry: "Wore it today" only            details: scent family, storage care
 *   watches         no laundry                                  details: material, servicing
 *   jewellery, bags, belts, sunglasses: no laundry              details: material and care for that thing
 *
 * The three underlying states are the same (`clean` / `worn` / `laundry`), so filters, the stylist's "clean only" rule
 * and the server's after-wear rule (lib/wardrobe/constants laundryAfterWear) keep working; only what each means and
 * whether it's shown change. Perfumes are never put in an outfit.
 */
import type { CategoryGroup, LaundryState } from "../db/schema";
import { GROUP_LABELS } from "./constants";

export type CareKind = "garment" | "outerwear" | "shoes" | "textile" | "fragrance" | "watch" | "jewellery" | "bag" | "hard";

type ItemLike = { categoryGroup: CategoryGroup; category: string; name: string; fabric?: string | null };

const FRAGRANCE = /\b(fragrances?|perfumes?|colognes?|parfum|attars?|ittar|edp|edt|eau de)\b/i;
const TEXTILE = /\b(caps?|hats?|beanies?|scarf|scarves|stoles?|mufflers?|gloves?|ties?|bandanas?|socks?|dupattas?|shawls?)\b/i;

export function careKind(item: ItemLike): CareKind {
  if (FRAGRANCE.test(`${item.category} ${item.name}`)) return "fragrance";
  switch (item.categoryGroup) {
    case "outerwear":
      return "outerwear";
    case "footwear":
      return "shoes";
    case "watch":
      return "watch";
    case "jewellery":
      return "jewellery";
    case "bag":
      return "bag";
    case "accessory":
      return TEXTILE.test(`${item.category} ${item.name}`) ? "textile" : "hard";
    default:
      return "garment";
  }
}

/** Is it something you dress in (outfits, the stylist)? Perfume isn't. */
export const isWearable = (item: ItemLike) => careKind(item) !== "fragrance";

export type CareState = {
  /** Section title in the item sheet. */
  section: string;
  /** What each state is called for this kind of piece. */
  labels: Record<LaundryState, string>;
  /** The button that puts it back to ready. */
  reset: string;
};

export type CareProfile = {
  kind: CareKind;
  /** The rail / section name for this piece ("Fragrance" for a perfume filed under accessories). */
  groupLabel: string;
  /** null = no laundry or cleaning state at all (perfume, watches, jewellery, bags, belts…). */
  state: CareState | null;
  /** Which detail rows make sense. */
  details: { material: "Fabric" | "Material" | null; fit: boolean; colour: boolean; scent: boolean };
  /** Which editor fields make sense. */
  editor: { pattern: boolean; fabric: "Fabric" | "Material" | null; styleDetail: boolean; fit: boolean; warmth: boolean; formality: boolean; seasons: boolean; occasions: boolean };
};

const GARMENT_STATE: CareState = { section: "Laundry", labels: { clean: "Clean", worn: "Worn", laundry: "In laundry" }, reset: "Mark clean" };

export function careProfile(item: ItemLike): CareProfile {
  const kind = careKind(item);
  const groupLabel = kind === "fragrance" ? "Fragrance" : GROUP_LABELS[item.categoryGroup];
  const all = { pattern: true, fabric: "Fabric" as const, styleDetail: true, fit: true, warmth: true, formality: true, seasons: true, occasions: true };
  switch (kind) {
    case "garment":
      return { kind, groupLabel, state: GARMENT_STATE, details: { material: "Fabric", fit: true, colour: true, scent: false }, editor: all };
    case "outerwear":
      return { kind, groupLabel, state: { section: "Cleaning", labels: { clean: "Ready", worn: "Needs a clean", laundry: "At the cleaner's" }, reset: "Mark ready" }, details: { material: "Fabric", fit: true, colour: true, scent: false }, editor: all };
    case "shoes":
      return {
        kind,
        groupLabel,
        state: { section: "Condition", labels: { clean: "Ready", worn: "Needs a clean", laundry: "Being cleaned" }, reset: "Mark ready" },
        details: { material: "Material", fit: true, colour: true, scent: false },
        editor: { ...all, pattern: false, fabric: "Material", styleDetail: true },
      };
    case "textile":
      return { kind, groupLabel, state: { section: "Wash", labels: { clean: "Clean", worn: "Needs a wash", laundry: "In the wash" }, reset: "Mark clean" }, details: { material: "Fabric", fit: false, colour: true, scent: false }, editor: { ...all, fit: false } };
    case "fragrance":
      return {
        kind,
        groupLabel,
        state: null,
        details: { material: null, fit: false, colour: false, scent: true },
        editor: { pattern: false, fabric: null, styleDetail: false, fit: false, warmth: false, formality: false, seasons: true, occasions: true },
      };
    case "watch":
    case "jewellery":
    case "bag":
    case "hard":
      return {
        kind,
        groupLabel,
        state: null,
        details: { material: "Material", fit: false, colour: true, scent: false },
        editor: { pattern: kind === "bag", fabric: "Material", styleDetail: true, fit: false, warmth: false, formality: true, seasons: true, occasions: true },
      };
  }
}

/** The usual care for a fabric, from its name. A rule of thumb, not the label: null when the fabric is unknown. */
export function fabricCare(fabric: string | null | undefined): string | null {
  const f = fabric?.toLowerCase() ?? "";
  if (!f) return null;
  if (/silk|velvet|brocade|zari|sequin/.test(f)) return "Dry clean";
  if (/cashmere|merino|wool|alpaca|mohair/.test(f)) return "Hand wash cold or dry clean";
  if (/leather|suede|nubuck/.test(f)) return "Wipe clean, condition";
  if (/down|puffer/.test(f)) return "Machine wash gentle, tumble dry low";
  if (/denim/.test(f)) return "Wash cold, inside out";
  if (/linen/.test(f)) return "Machine wash cold, line dry";
  if (/cotton|jersey|piqué|pique|poplin|oxford|chambray|twill|canvas|fleece|polyester|nylon|spandex|elastane/.test(f)) return "Machine wash cold";
  return null;
}

/** The usual care for this piece, in a few words. */
export function careAdvice(item: ItemLike): string | null {
  const kind = careKind(item);
  const f = (item.fabric ?? "").toLowerCase();
  const text = `${item.category} ${item.name}`.toLowerCase();
  switch (kind) {
    case "garment":
    case "outerwear":
    case "textile":
      return fabricCare(item.fabric);
    case "shoes":
      if (/suede|nubuck/.test(f + text)) return "Brush, protect from rain";
      if (/leather/.test(f + text) || /oxford|derby|loafer|brogue|chelsea/.test(text)) return "Wipe, polish, use shoe trees";
      return "Wipe clean, air out between wears";
    case "fragrance":
      return "Keep cool and out of sunlight";
    case "watch":
      return /quartz|battery/.test(text) ? "Battery every 2 to 3 years" : "Service every 3 to 5 years";
    case "jewellery":
      return "Store dry, wipe after wearing";
    case "bag":
      return /leather/.test(f + text) ? "Condition the leather, store stuffed" : "Store stuffed and upright";
    case "hard":
      if (/sunglass|shades/.test(text)) return "Microfibre cloth, keep in the case";
      if (/belt|leather/.test(f + text)) return "Condition the leather now and then";
      return null;
  }
}
