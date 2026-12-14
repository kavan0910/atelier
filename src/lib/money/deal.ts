/**
 * The deal rule (SPEC §10), pure:
 *   (drop ≥ dropPercent vs the reference price  OR  price ≤ targetPrice)
 *   AND fits the remaining monthly budget for that currency (or the converted budget)
 *   AND (item is on the wishlist OR fills a gap)
 * Reference price = max(prices checked in the last 30 days before `now`, price when wishlisted).
 */
import { DEFAULT_DEAL_DROP_PERCENT } from "./budget-core";

export const DEAL_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export type DealInput = {
  /** The newly observed price (in `currency`). */
  price: number;
  currency: string;
  /** Previous checks (any currency; only same-currency rows within 30 days count). The new check may be included. */
  history: readonly { price: number; currency: string; checkedAt: number }[];
  /** Price when wishlisted (items.price), same currency as `currency`. */
  wishlistPrice?: number | null;
  targetPrice?: number | null;
  /** Minimum % drop (default 15). */
  dropPercent?: number | null;
  /** Remaining budget in `currency`; null/undefined = no budget set (never blocks). */
  remaining?: number | null;
  isWishlisted: boolean;
  fillsGap?: boolean;
  now: number;
};

export type DealTrigger = "drop" | "target";
export type DealBlock = "no_trigger" | "budget" | "not_relevant" | "invalid_price";

export type DealResult = {
  isDeal: boolean;
  triggers: DealTrigger[];
  /** Why it is not a deal (empty when it is). */
  blockedBy: DealBlock[];
  /** Reference price used for the drop (null when there is no history and no wishlist price). */
  reference: number | null;
  /** % below the reference (≤ 0 when the price went up). */
  dropPct: number | null;
  fitsBudget: boolean;
};

const EPS = 1e-9;

export function referencePrice(input: Pick<DealInput, "currency" | "history" | "wishlistPrice" | "now">): number | null {
  let ref: number | null = input.wishlistPrice != null && input.wishlistPrice > 0 ? input.wishlistPrice : null;
  const cur = input.currency.toUpperCase();
  for (const h of input.history) {
    if (h.currency.toUpperCase() !== cur) continue;
    if (h.checkedAt > input.now || input.now - h.checkedAt > DEAL_WINDOW_MS) continue;
    if (!(h.price > 0)) continue;
    if (ref == null || h.price > ref) ref = h.price;
  }
  return ref;
}

export function evaluateDeal(input: DealInput): DealResult {
  const { price } = input;
  if (!Number.isFinite(price) || price <= 0) {
    return { isDeal: false, triggers: [], blockedBy: ["invalid_price"], reference: null, dropPct: null, fitsBudget: false };
  }
  const threshold = input.dropPercent != null && input.dropPercent > 0 ? input.dropPercent : DEFAULT_DEAL_DROP_PERCENT;
  const reference = referencePrice(input);
  const dropPct = reference != null ? ((reference - price) / reference) * 100 : null;

  const triggers: DealTrigger[] = [];
  if (dropPct != null && dropPct + EPS >= threshold) triggers.push("drop");
  if (input.targetPrice != null && input.targetPrice > 0 && price <= input.targetPrice + EPS) triggers.push("target");

  const fitsBudget = input.remaining == null || price <= input.remaining + EPS;
  const relevant = input.isWishlisted || !!input.fillsGap;

  const blockedBy: DealBlock[] = [];
  if (!triggers.length) blockedBy.push("no_trigger");
  if (!fitsBudget) blockedBy.push("budget");
  if (!relevant) blockedBy.push("not_relevant");

  return { isDeal: blockedBy.length === 0, triggers, blockedBy, reference, dropPct, fitsBudget };
}

export const dealDedupeKey = (itemId: string, price: number) => `deal:${itemId}:${Math.round(price * 100) / 100}`;
