/**
 * Client-safe money helpers: formatting and conversion against a rates table.
 * No I/O here — server code fetches rates in ./fx.ts; the UI formats with these.
 */

/** Currencies the owner budgets in (SPEC §10). Other ISO codes still format and convert. */
export const BUDGET_CURRENCIES = ["CAD", "INR"] as const;
/** Home currency when the owner hasn't chosen one. */
export const DEFAULT_HOME_CURRENCY = "CAD";
export type BudgetCurrency = (typeof BUDGET_CURRENCIES)[number];

/** Rates table: 1 unit of `base` = rates[X] units of X. `rates[base]` is implied as 1. */
export type RateTable = { base: string; rates: Record<string, number> };

export type RatesSource = "live" | "cache" | "fallback";
export type ResolvedRates = RateTable & { source: RatesSource; fetchedAt: number; warning?: string };

/** Base for every rates table we fetch/cache. */
export const FX_BASE = "CAD";
/** Symbols requested from the FX API. */
export const FX_SYMBOLS = ["INR", "USD", "EUR", "GBP", "AED", "SGD", "AUD"] as const;

/**
 * Last-known table (ECB via Frankfurter, 2026-11-27). Used only when the API is unreachable and
 * no cached row ≤ 7 days old exists; callers surface a warning.
 */
export const FALLBACK_RATES: RateTable = {
  base: "CAD",
  rates: { CAD: 1, INR: 65.287, USD: 0.70201, EUR: 0.6105, GBP: 0.5295, AED: 2.578, SGD: 0.9135, AUD: 1.0795 },
};
export const FALLBACK_RATES_DATE = "2026-11-27";

export const normCurrency = (c: string | null | undefined): string | null => {
  const s = c?.trim().toUpperCase();
  return s && /^[A-Z]{3}$/.test(s) ? s : null;
};

function rateOf(table: RateTable, code: string): number | null {
  if (code === table.base) return 1;
  const r = table.rates[code];
  return typeof r === "number" && Number.isFinite(r) && r > 0 ? r : null;
}

/** Convert via the table's base. Returns null when either currency is unknown. */
export function convertWith(table: RateTable, amount: number, from: string, to: string): number | null {
  const f = normCurrency(from), t = normCurrency(to);
  if (!f || !t || !Number.isFinite(amount)) return null;
  if (f === t) return amount;
  const rf = rateOf(table, f), rt = rateOf(table, t);
  if (rf == null || rt == null) return null;
  return (amount / rf) * rt;
}

const fmtCache = new Map<string, Intl.NumberFormat>();
function formatter(currency: string, digits: number, compact: boolean): Intl.NumberFormat {
  const key = `${currency}|${digits}|${compact}`;
  let f = fmtCache.get(key);
  if (!f) {
    // en-IN gives ₹ with lakh/crore grouping (₹1,23,456); en-CA gives "$" for CAD and "US$" for USD.
    const locale = currency === "INR" ? "en-IN" : "en-CA";
    try {
      f = new Intl.NumberFormat(locale, {
        style: "currency",
        currency,
        currencyDisplay: "symbol",
        minimumFractionDigits: compact ? 0 : digits,
        maximumFractionDigits: compact ? 1 : digits,
        ...(compact ? { notation: "compact" as const } : {}),
      });
    } catch {
      f = new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
    }
    fmtCache.set(key, f);
  }
  return f;
}

/**
 * "$1,299.50" · "$49" (CAD) · "US$20" · "₹1,23,456". Whole amounts drop the decimals; `compact` gives "₹1.2L"-style short forms.
 * Unknown/invalid currency codes fall back to "1,234 XYZ".
 */
export function formatMoney(amount: number, currency: string | null | undefined, opts: { compact?: boolean; decimals?: number } = {}): string {
  const code = normCurrency(currency);
  if (!Number.isFinite(amount)) return "—";
  const digits = opts.decimals ?? (Math.abs(amount - Math.round(amount)) < 0.005 ? 0 : 2);
  const value = digits === 0 ? Math.round(amount) : amount;
  if (!code) return new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(value);
  const f = formatter(code, digits, !!opts.compact);
  const out = f.format(value);
  return f.resolvedOptions().style === "currency" ? out : `${out} ${code}`;
}

/** "$" / "₹" — just the symbol, for input adornments. */
export function currencySymbol(currency: string): string {
  const code = normCurrency(currency) ?? currency;
  try {
    const parts = formatter(code, 0, false).formatToParts(0);
    return parts.find((p) => p.type === "currency")?.value ?? code;
  } catch {
    return code;
  }
}
