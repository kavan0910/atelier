/**
 * Pure budget math (SPEC §10). Two modes:
 *  - separate (default): one monthly budget per currency; each purchase counts against its own currency.
 *  - converted: a single monthly budget in a home currency; every purchase is converted into it.
 * A currency with no budget set is "unbudgeted": deals are never blocked by it.
 */
import type { Settings } from "../db/schema";
import { DEFAULT_HOME_CURRENCY, convertWith, normCurrency, type RateTable } from "./currency";

/** Settings plus money keys not yet in the shared Settings type (see report: request to add `homeCurrency`). */
export type MoneySettings = Settings & { homeCurrency?: string };

export const DEFAULT_DEAL_DROP_PERCENT = 15;

export type SpendItem = {
  status: string;
  price: number | null;
  currency: string | null;
  purchasedAt: number | null;
};

export type BudgetMeter = {
  currency: string;
  /** null = no budget set for this currency. */
  budget: number | null;
  spent: number;
  remaining: number | null;
  /** 0..1+ (spent / budget); null without a budget. */
  ratio: number | null;
  over: boolean;
  /** Purchases counted this month. */
  count: number;
};

export type BudgetSummary = {
  mode: "separate" | "converted";
  month: string; // YYYY-MM
  homeCurrency: string;
  meters: BudgetMeter[];
  /** Purchases whose currency could not be converted (converted mode only). */
  unconverted: { currency: string; amount: number }[];
};

const pad = (n: number) => String(n).padStart(2, "0");

/** Local-time "YYYY-MM" for an epoch-ms timestamp (or Date). */
export function monthKey(at: number | Date): string {
  const d = typeof at === "number" ? new Date(at) : at;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

/** [start, end) local epoch-ms bounds of a "YYYY-MM" month. */
export function monthBounds(month: string): [number, number] {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) throw new Error(`Invalid month "${month}"`);
  const y = Number(m[1]), mo = Number(m[2]) - 1;
  return [new Date(y, mo, 1).getTime(), new Date(y, mo + 1, 1).getTime()];
}

export function shiftMonth(month: string, delta: number): string {
  const [start] = monthBounds(month);
  const d = new Date(start);
  d.setMonth(d.getMonth() + delta);
  return monthKey(d);
}

export function budgetMode(s: MoneySettings | null | undefined): "separate" | "converted" {
  return s?.budgetMode === "converted" ? "converted" : "separate";
}

export function homeCurrency(s: MoneySettings | null | undefined): string {
  return normCurrency(s?.homeCurrency) ?? DEFAULT_HOME_CURRENCY;
}

export function dealDropPercent(s: MoneySettings | null | undefined): number {
  const v = s?.dealDropPercent;
  return typeof v === "number" && Number.isFinite(v) && v > 0 && v < 100 ? v : DEFAULT_DEAL_DROP_PERCENT;
}

/** Owned purchases inside the month with a price → total per currency (and count). */
export function spendByCurrency(items: readonly SpendItem[], month: string): Map<string, { amount: number; count: number }> {
  const [start, end] = monthBounds(month);
  const out = new Map<string, { amount: number; count: number }>();
  for (const it of items) {
    if (it.status !== "owned" || it.purchasedAt == null || it.price == null || !(it.price >= 0)) continue;
    if (it.purchasedAt < start || it.purchasedAt >= end) continue;
    const cur = normCurrency(it.currency);
    if (!cur) continue;
    const e = out.get(cur) ?? { amount: 0, count: 0 };
    e.amount += it.price;
    e.count += 1;
    out.set(cur, e);
  }
  return out;
}

function meter(currency: string, budget: number | null, spent: number, count: number): BudgetMeter {
  const b = budget != null && budget > 0 ? budget : null;
  const remaining = b == null ? null : b - spent;
  return { currency, budget: b, spent, remaining, ratio: b == null ? null : spent / b, over: remaining != null && remaining < 0, count };
}

/**
 * Converted-mode budget: `budgets[home]` if set; otherwise the sum of every configured budget converted into
 * home (so switching modes keeps the same overall allowance).
 */
export function convertedBudget(s: MoneySettings | null | undefined, rates: RateTable): number | null {
  const home = homeCurrency(s);
  const budgets = (s?.budgets ?? {}) as Record<string, number | undefined>;
  const direct = budgets[home];
  if (direct != null && direct > 0) return direct;
  let total = 0, any = false;
  for (const [cur, amt] of Object.entries(budgets)) {
    if (amt == null || !(amt > 0)) continue;
    const c = convertWith(rates, amt, cur, home);
    if (c != null) {
      total += c;
      any = true;
    }
  }
  return any ? total : null;
}

export function computeBudgets(input: { settings: MoneySettings | null | undefined; items: readonly SpendItem[]; month: string; rates: RateTable }): BudgetSummary {
  const { settings, items, month, rates } = input;
  const mode = budgetMode(settings);
  const home = homeCurrency(settings);
  const spend = spendByCurrency(items, month);
  const budgets = (settings?.budgets ?? {}) as Record<string, number | undefined>;

  if (mode === "converted") {
    let spent = 0, count = 0;
    const unconverted: BudgetSummary["unconverted"] = [];
    for (const [cur, { amount, count: n }] of spend) {
      const c = convertWith(rates, amount, cur, home);
      if (c == null) unconverted.push({ currency: cur, amount });
      else {
        spent += c;
        count += n;
      }
    }
    return { mode, month, homeCurrency: home, meters: [meter(home, convertedBudget(settings, rates), spent, count)], unconverted };
  }

  // Home currency always; other currencies (e.g. INR) only once they have a budget or spending.
  const currencies = new Set<string>([home]);
  for (const c of spend.keys()) currencies.add(c);
  for (const [c, v] of Object.entries(budgets)) if (v != null && normCurrency(c)) currencies.add(c.toUpperCase());
  const meters = [...currencies].map((c) => {
    const s = spend.get(c);
    return meter(c, budgets[c] ?? null, s?.amount ?? 0, s?.count ?? 0);
  });
  return { mode, month, homeCurrency: home, meters, unconverted: [] };
}

/**
 * Remaining budget expressed in `currency`.
 *  - separate: that currency's meter (null = no budget set → unlimited).
 *  - converted: the single home meter, converted into `currency` (null = no budget or unconvertible).
 */
export function remainingIn(summary: BudgetSummary, currency: string, rates: RateTable): number | null {
  const cur = normCurrency(currency);
  if (!cur) return null;
  if (summary.mode === "converted") {
    const m = summary.meters[0];
    if (!m || m.remaining == null) return null;
    return convertWith(rates, m.remaining, m.currency, cur);
  }
  return summary.meters.find((m) => m.currency === cur)?.remaining ?? null;
}
