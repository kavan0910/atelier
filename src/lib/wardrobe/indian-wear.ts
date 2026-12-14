/**
 * "Include Indian wear" rule. Pure and client-safe (used by the stylist, gaps, packing, quiz, stores and the UI).
 *
 * Recommendations are Western by default. Indian wear (kurtas, sarees, juttis…) is suggested only when the owner
 * switches the setting on, or already owns at least ETHNIC_OWNED_THRESHOLD ethnic pieces.
 */
import type { CategoryGroup } from "../db/schema";

export const ETHNIC_OWNED_THRESHOLD = 2;

/** Category groups that only hold Indian wear. */
export const INDIAN_GROUPS: ReadonlySet<CategoryGroup> = new Set<CategoryGroup>(["ethnic_top", "ethnic_bottom", "ethnic_set", "drape"]);

/** Indian pieces filed under Western groups (shoes, jewellery, bags, headwear). */
const INDIAN_ACCESSORY_RE = /\b(jutti|juttis|juti|mojari|mojaris|kolhapuri|kolhapuris|nagra|khussa|jhumka|jhumkas|maang ?tikka|potli|kada|safa|pagdi|bindi|payal|chooda)\b/i;

type PieceLike = { categoryGroup: CategoryGroup; category?: string | null; subcategory?: string | null; name?: string | null };

/** True for garments in the ethnic groups and for Indian shoes/jewellery/bags. A plain shawl or stole is not Indian. */
export function isIndianPiece(item: PieceLike): boolean {
  const text = `${item.category ?? ""} ${item.subcategory ?? ""} ${item.name ?? ""}`;
  if (item.categoryGroup === "drape") return !/^\s*(stole|shawl|scarf|pocket square)\b/i.test(item.category ?? "") || INDIAN_ACCESSORY_RE.test(text);
  if (INDIAN_GROUPS.has(item.categoryGroup)) return true;
  return INDIAN_ACCESSORY_RE.test(text);
}

/** Count of owned pieces in the ethnic groups (what the threshold looks at). */
export function countEthnicPieces(items: readonly PieceLike[]): number {
  return items.filter((i) => INDIAN_GROUPS.has(i.categoryGroup)).length;
}

export type IndianWearState = {
  /** Effective: suggest Indian wear and Indian stores. */
  on: boolean;
  /** The saved setting. */
  setting: boolean;
  /** Why it is on: the setting, or the pieces the owner already has. Null when off. */
  reason: "setting" | "owned" | null;
  ethnicOwned: number;
};

/** Effective rule: on if the setting is on OR the owner owns at least two ethnic pieces. */
export function indianWearState(setting: boolean | null | undefined, ethnicOwned: number): IndianWearState {
  const s = setting === true;
  const owned = ethnicOwned >= ETHNIC_OWNED_THRESHOLD;
  return { on: s || owned, setting: s, reason: s ? "setting" : owned ? "owned" : null, ethnicOwned };
}

/** One plain line of help under the toggle. */
export function indianWearHelp(state: IndianWearState): string {
  if (!state.setting && state.reason === "owned") {
    return `On because you own ${state.ethnicOwned} Indian pieces. Kurtas, sarees and Indian stores can appear in suggestions.`;
  }
  return "Adds kurtas, sarees and other Indian pieces to looks, gaps and the quiz, and suggests Indian stores.";
}
