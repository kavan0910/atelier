import "server-only";
/**
 * FX for the app: Frankfurter (ECB) rates cached in `fx_rates`, with stale-cache and hard-coded fallbacks.
 *
 *   const rates = await getRates();            // ResolvedRates (source: live | cache | fallback, warning?)
 *   await convert(1299, "INR", "CAD");         // number | null
 *   formatMoney(123456, "INR")                 // "₹1,23,456"
 */
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { convertWith, FX_BASE, type ResolvedRates } from "./currency";
import { resolveRates, type CachedRates } from "./fx-core";

export { formatMoney, convertWith, currencySymbol, BUDGET_CURRENCIES } from "./currency";
export type { ResolvedRates, RateTable } from "./currency";

const g = globalThis as unknown as { __atelierFx?: { at: number; value: ResolvedRates } };
const MEMO_MS = 10 * 60 * 1000;

function readCache(base: string): CachedRates | null {
  const row = db.select().from(schema.fxRates).where(eq(schema.fxRates.base, base)).get();
  return row ?? null;
}

function writeCache(row: CachedRates) {
  db.insert(schema.fxRates)
    .values(row)
    .onConflictDoUpdate({ target: schema.fxRates.base, set: { rates: row.rates, fetchedAt: row.fetchedAt } })
    .run();
}

/** Current rates (memoised in-process for 10 min). `force` bypasses caches and hits the API. */
export async function getRates(opts: { force?: boolean } = {}): Promise<ResolvedRates> {
  const now = Date.now();
  const memo = g.__atelierFx;
  if (!opts.force && memo && now - memo.at < MEMO_MS) return memo.value;
  const value = await resolveRates({ now, fetchImpl: fetch, readCache, writeCache, force: opts.force }, FX_BASE);
  if (value.warning) console.warn(`[fx] ${value.warning}`);
  g.__atelierFx = { at: now, value };
  return value;
}

/** Convert an amount between ISO currencies. null when a currency is unknown to the rates table. */
export async function convert(amount: number, from: string, to: string): Promise<number | null> {
  if (from.toUpperCase() === to.toUpperCase()) return amount;
  return convertWith(await getRates(), amount, from, to);
}

/** The rates already in memory (no I/O), or null before the first getRates() in this process. */
export function cachedRates(): ResolvedRates | null {
  return g.__atelierFx?.value ?? null;
}
