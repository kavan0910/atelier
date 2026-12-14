import { describe, expect, it } from "vitest";
import { computeBudgets, convertedBudget, dealDropPercent, homeCurrency, monthBounds, monthKey, remainingIn, shiftMonth, spendByCurrency, type SpendItem } from "./budget-core";

const R = { base: "CAD", rates: { INR: 60 } };
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime();
const buy = (price: number | null, currency: string | null, when: number | null, status = "owned"): SpendItem => ({ price, currency, purchasedAt: when, status });

const ITEMS: SpendItem[] = [
  buy(3000, "INR", at(2026, 11, 2)),
  buy(1500, "inr", at(2026, 11, 30)),
  buy(100, "CAD", at(2026, 11, 15)),
  buy(999, "INR", at(2026, 10, 31)), // previous month
  buy(50, "CAD", at(2026, 12, 1)), // next month
  buy(400, "INR", at(2026, 11, 3), "wishlist"), // not owned
  buy(null, "INR", at(2026, 11, 3)), // no price
  buy(10, "USD", at(2026, 11, 4)),
];

describe("months", () => {
  it("keys and bounds are local and contiguous", () => {
    expect(monthKey(at(2026, 1, 31))).toBe("2026-01");
    const [s, e] = monthBounds("2026-12");
    expect(new Date(s).getDate()).toBe(1);
    expect(monthKey(e)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(() => monthBounds("2026-1")).toThrow();
  });
});

describe("spendByCurrency", () => {
  it("counts owned priced purchases inside the month only", () => {
    const s = spendByCurrency(ITEMS, "2026-11");
    expect(s.get("INR")).toEqual({ amount: 4500, count: 2 });
    expect(s.get("CAD")).toEqual({ amount: 100, count: 1 });
    expect(s.get("USD")).toEqual({ amount: 10, count: 1 });
    expect(spendByCurrency(ITEMS, "2026-10").get("INR")?.amount).toBe(999);
    expect(spendByCurrency(ITEMS, "2026-12").get("CAD")?.amount).toBe(50);
  });
});

describe("separate mode (default)", () => {
  const s = computeBudgets({ settings: { budgets: { INR: 10000, CAD: 80 } }, items: ITEMS, month: "2026-11", rates: R });
  it("has independent meters per currency", () => {
    expect(s.mode).toBe("separate");
    const inr = s.meters.find((m) => m.currency === "INR")!;
    const cad = s.meters.find((m) => m.currency === "CAD")!;
    expect(inr).toMatchObject({ budget: 10000, spent: 4500, remaining: 5500, over: false });
    expect(cad).toMatchObject({ budget: 80, spent: 100, remaining: -20, over: true });
    expect(s.meters.find((m) => m.currency === "USD")).toMatchObject({ budget: null, remaining: null, spent: 10 });
  });
  it("remainingIn reads the currency's own meter; unbudgeted → null", () => {
    expect(remainingIn(s, "INR", R)).toBe(5500);
    expect(remainingIn(s, "cad", R)).toBe(-20);
    expect(remainingIn(s, "USD", R)).toBeNull();
  });
  it("shows only the CAD meter when nothing else is set, and INR once it has a budget", () => {
    const e = computeBudgets({ settings: {}, items: [], month: "2026-11", rates: R });
    expect(e.meters.map((m) => m.currency)).toEqual(["CAD"]);
    expect(e.meters.every((m) => m.budget == null && m.spent === 0)).toBe(true);
    const withInr = computeBudgets({ settings: { budgets: { INR: 5000 } }, items: [], month: "2026-11", rates: R });
    expect(withInr.meters.map((m) => m.currency).sort()).toEqual(["CAD", "INR"]);
  });
  it("a new month starts fresh", () => {
    const dec = computeBudgets({ settings: { budgets: { CAD: 80 } }, items: ITEMS, month: "2026-12", rates: R });
    expect(dec.meters.find((m) => m.currency === "CAD")).toMatchObject({ spent: 50, remaining: 30 });
  });
});

describe("converted mode", () => {
  it("pools spend into the home currency", () => {
    const s = computeBudgets({ settings: { budgetMode: "converted", homeCurrency: "CAD", budgets: { CAD: 200 } }, items: ITEMS, month: "2026-11", rates: R });
    expect(s.meters).toHaveLength(1);
    expect(s.meters[0].currency).toBe("CAD");
    expect(s.meters[0].spent).toBeCloseTo(100 + 4500 / 60);
    expect(s.meters[0].remaining).toBeCloseTo(200 - 175);
    expect(s.unconverted).toEqual([{ currency: "USD", amount: 10 }]);
    expect(remainingIn(s, "INR", R)).toBeCloseTo(25 * 60);
  });
  it("without a home-currency budget, sums every budget converted", () => {
    expect(convertedBudget({ budgetMode: "converted", homeCurrency: "INR", budgets: { CAD: 100, INR: undefined } }, R)).toBe(6000);
    expect(convertedBudget({ homeCurrency: "INR", budgets: { INR: 5000, CAD: 100 } }, R)).toBe(5000);
    expect(convertedBudget({ homeCurrency: "INR" }, R)).toBeNull();
  });
  it("defaults home currency to CAD (INR still converts in)", () => {
    const s = computeBudgets({ settings: { budgetMode: "converted", budgets: { INR: 12000 } }, items: ITEMS, month: "2026-11", rates: R });
    expect(s.homeCurrency).toBe("CAD");
    expect(homeCurrency({})).toBe("CAD");
    expect(s.meters[0].spent).toBeCloseTo(4500 / 60 + 100);
    expect(s.meters[0].budget).toBeCloseTo(12000 / 60);
  });
  it("keeps INR as a home currency when chosen", () => {
    const s = computeBudgets({ settings: { budgetMode: "converted", homeCurrency: "INR", budgets: { INR: 12000 } }, items: ITEMS, month: "2026-11", rates: R });
    expect(s.homeCurrency).toBe("INR");
    expect(s.meters[0].spent).toBeCloseTo(4500 + 100 * 60);
  });
});

describe("dealDropPercent", () => {
  it("defaults to 15 and rejects nonsense", () => {
    expect(dealDropPercent({})).toBe(15);
    expect(dealDropPercent({ dealDropPercent: 25 })).toBe(25);
    expect(dealDropPercent({ dealDropPercent: 0 })).toBe(15);
    expect(dealDropPercent({ dealDropPercent: 150 })).toBe(15);
  });
});
