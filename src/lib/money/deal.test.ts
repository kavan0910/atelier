import { describe, expect, it } from "vitest";
import { dealDedupeKey, evaluateDeal, referencePrice, DEAL_WINDOW_MS, type DealInput } from "./deal";

const NOW = Date.UTC(2026, 10, 28);
const DAY = 86_400_000;
const h = (price: number, daysAgo: number, currency = "INR") => ({ price, currency, checkedAt: NOW - daysAgo * DAY });

const base = (o: Partial<DealInput> = {}): DealInput => ({
  price: 850,
  currency: "INR",
  history: [h(1000, 10), h(950, 3)],
  wishlistPrice: null,
  targetPrice: null,
  dropPercent: 15,
  remaining: null,
  isWishlisted: true,
  fillsGap: false,
  now: NOW,
  ...o,
});

describe("referencePrice", () => {
  it("is the max of last-30-day same-currency checks and the wishlisted price", () => {
    expect(referencePrice(base())).toBe(1000);
    expect(referencePrice(base({ wishlistPrice: 1200 }))).toBe(1200);
    expect(referencePrice(base({ history: [h(2000, 31), h(900, 5)] }))).toBe(900);
    expect(referencePrice(base({ history: [h(2000, 2, "CAD"), h(900, 5)] }))).toBe(900);
    expect(referencePrice(base({ history: [{ price: 5000, currency: "INR", checkedAt: NOW + DAY }] }))).toBeNull();
    expect(referencePrice(base({ history: [], wishlistPrice: null }))).toBeNull();
    expect(referencePrice(base({ history: [{ price: 990, currency: "inr", checkedAt: NOW - DEAL_WINDOW_MS }] }))).toBe(990);
  });
});

// trigger × budget × relevance matrix
type Row = [string, Partial<DealInput>, boolean, string[]];
const MATRIX: Row[] = [
  ["15% drop exactly, wishlisted, no budget", {}, true, []],
  ["14.9% drop → no trigger", { price: 851 }, false, ["no_trigger"]],
  ["drop ≥ custom threshold 10%", { price: 900, dropPercent: 10 }, true, []],
  ["drop below custom threshold 20%", { dropPercent: 20 }, false, ["no_trigger"]],
  ["below target, no drop", { price: 990, targetPrice: 1000 }, true, []],
  ["equal to target", { price: 1000, history: [], targetPrice: 1000 }, true, []],
  ["above target, small drop", { price: 990, targetPrice: 900 }, false, ["no_trigger"]],
  ["drop but over budget", { remaining: 500 }, false, ["budget"]],
  ["drop, exactly the remaining budget", { remaining: 850 }, true, []],
  ["target hit but negative remaining", { price: 990, targetPrice: 1000, remaining: -1 }, false, ["budget"]],
  ["drop but not wishlisted and no gap", { isWishlisted: false }, false, ["not_relevant"]],
  ["drop, not wishlisted but fills a gap", { isWishlisted: false, fillsGap: true }, true, []],
  ["nothing at all", { price: 990, isWishlisted: false, remaining: 10 }, false, ["no_trigger", "budget", "not_relevant"]],
  ["drop vs wishlisted price, no history", { history: [], wishlistPrice: 1000 }, true, []],
  ["price went up", { price: 1100 }, false, ["no_trigger"]],
  ["old peak outside window ignored", { history: [h(5000, 40), h(900, 2)] }, false, ["no_trigger"]],
  ["invalid price", { price: 0 }, false, ["invalid_price"]],
  ["dropPercent null → default 15", { dropPercent: null }, true, []],
];

describe("evaluateDeal matrix", () => {
  it.each(MATRIX)("%s", (_name, o, isDeal, blocked) => {
    const r = evaluateDeal(base(o));
    expect(r.isDeal).toBe(isDeal);
    expect(r.blockedBy).toEqual(blocked);
  });

  it("reports both triggers and the drop %", () => {
    const r = evaluateDeal(base({ price: 700, targetPrice: 750 }));
    expect(r.triggers).toEqual(["drop", "target"]);
    expect(r.dropPct).toBeCloseTo(30);
    expect(r.reference).toBe(1000);
    expect(r.fitsBudget).toBe(true);
  });

  it("dedupe key is stable per item and price", () => {
    expect(dealDedupeKey("itm_1", 849.999)).toBe("deal:itm_1:850");
    expect(dealDedupeKey("itm_1", 849.5)).toBe("deal:itm_1:849.5");
  });
});
