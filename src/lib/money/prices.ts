import "server-only";
/**
 * Wishlist price tracking (SPEC §10: "price check twice daily").
 * Re-fetches product pages with the existing guarded fetcher + extractor, politely: sequential, a minimum
 * delay per host, a timeout and a byte cap. Items that fail MAX_FAILURES times in a row are paused (retried
 * weekly) and surfaced in the Shop screen. Each success inserts a price_checks row, updates lastPrice /
 * lastCheckedAt and evaluates the deal rule → notify().
 */
import { and, asc, eq, gte, inArray, isNotNull, like } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { extractProductMeta, safeFetch } from "@/lib/wardrobe/product";
import { notify } from "@/lib/notify";
import type { Item } from "@/lib/wardrobe/queries";
import { convertWith, formatMoney, normCurrency, type RateTable } from "./currency";
import { computeBudgets, dealDropPercent, monthKey, remainingIn } from "./budget-core";
import { getMoneySettings, listPurchases } from "./budget";
import { dealDedupeKey, evaluateDeal, DEAL_WINDOW_MS, type DealResult } from "./deal";
import { getRates } from "./fx";

export { evaluateDeal, referencePrice, dealDedupeKey, type DealInput, type DealResult } from "./deal";

export const MAX_FAILURES = 5;
export const PAUSED_RETRY_MS = 7 * 24 * 60 * 60 * 1000;
export const PER_HOST_DELAY_MS = 6_000;
export const BETWEEN_REQUESTS_MS = 750;
const FETCH_TIMEOUT_MS = 12_000;
const MAX_PAGE_BYTES = 4 * 1024 * 1024;
const FAIL_PREFIX = "price-item:";

export type PricePoint = { price: number; currency: string; checkedAt: number };

export type FailureState = { failures: number; lastError: string | null; lastAttemptAt: number | null; paused: boolean };

export type CheckOutcome =
  | { itemId: string; ok: true; price: number; currency: string; previous: number | null; deal: DealResult | null; notified: boolean }
  | { itemId: string; ok: false; error: string; failures: number; paused: boolean }
  | { itemId: string; ok: false; skipped: "paused" };

// ───────────── failure bookkeeping (job_runs rows "price-item:<id>") ─────────────

export function getFailureStates(itemIds: string[]): Map<string, FailureState> {
  const out = new Map<string, FailureState>();
  if (!itemIds.length) return out;
  const rows = db.select().from(schema.jobRuns).where(inArray(schema.jobRuns.name, itemIds.map((id) => FAIL_PREFIX + id))).all();
  for (const r of rows) {
    const n = Number(/^fail:(\d+)$/.exec(r.lastStatus ?? "")?.[1] ?? 0);
    out.set(r.name.slice(FAIL_PREFIX.length), { failures: n, lastError: r.lastError, lastAttemptAt: r.lastRunAt, paused: n >= MAX_FAILURES });
  }
  return out;
}

function recordFailure(itemId: string, error: string, now: number): FailureState {
  const prev = getFailureStates([itemId]).get(itemId)?.failures ?? 0;
  const failures = prev + 1;
  const name = FAIL_PREFIX + itemId;
  const set = { lastRunAt: now, lastStatus: `fail:${failures}`, lastError: error.slice(0, 300) };
  db.insert(schema.jobRuns).values({ name, ...set }).onConflictDoUpdate({ target: schema.jobRuns.name, set }).run();
  return { failures, lastError: error, lastAttemptAt: now, paused: failures >= MAX_FAILURES };
}

export function clearFailures(itemId: string) {
  db.delete(schema.jobRuns).where(eq(schema.jobRuns.name, FAIL_PREFIX + itemId)).run();
}

/** Remove bookkeeping rows for items that no longer exist (cheap housekeeping each run). */
function pruneFailureRows(liveIds: Set<string>) {
  const rows = db.select({ name: schema.jobRuns.name }).from(schema.jobRuns).where(like(schema.jobRuns.name, `${FAIL_PREFIX}%`)).all();
  for (const r of rows) if (!liveIds.has(r.name.slice(FAIL_PREFIX.length))) db.delete(schema.jobRuns).where(eq(schema.jobRuns.name, r.name)).run();
}

// ───────────── history ─────────────

/** Price checks per item, oldest first (optionally only since `sinceMs`). Scoped via the items' userId. */
export function getPriceHistory(userId: string, itemIds: string[], sinceMs?: number): Map<string, PricePoint[]> {
  const out = new Map<string, PricePoint[]>();
  if (!itemIds.length) return out;
  const conds = [eq(schema.items.userId, userId), inArray(schema.priceChecks.itemId, itemIds)];
  if (sinceMs != null) conds.push(gte(schema.priceChecks.checkedAt, sinceMs));
  const rows = db
    .select({ itemId: schema.priceChecks.itemId, price: schema.priceChecks.price, currency: schema.priceChecks.currency, checkedAt: schema.priceChecks.checkedAt })
    .from(schema.priceChecks)
    .innerJoin(schema.items, eq(schema.items.id, schema.priceChecks.itemId))
    .where(and(...conds))
    .orderBy(asc(schema.priceChecks.checkedAt))
    .all();
  for (const r of rows) {
    const arr = out.get(r.itemId) ?? [];
    arr.push({ price: r.price, currency: r.currency, checkedAt: r.checkedAt });
    out.set(r.itemId, arr);
  }
  return out;
}

// ───────────── fetching ─────────────

const sleepReal = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Fetch the product page and read the current price (in the page's currency, falling back to the item's). */
export async function fetchCurrentPrice(sourceUrl: string, fallbackCurrency: string | null): Promise<{ price: number; currency: string }> {
  const { body, contentType, finalUrl } = await safeFetch(sourceUrl, { maxBytes: MAX_PAGE_BYTES, timeoutMs: FETCH_TIMEOUT_MS });
  if (contentType && !/html|xml/i.test(contentType)) throw new Error("The link no longer points to a product page.");
  const meta = extractProductMeta(body.toString("utf8"), finalUrl);
  if (meta.price == null || !(meta.price > 0)) throw new Error("Couldn't find a price on the page.");
  const currency = normCurrency(meta.currency) ?? normCurrency(fallbackCurrency);
  if (!currency) throw new Error("Couldn't tell which currency the page uses.");
  return { price: meta.price, currency };
}

type UserCtx = { remainingIn: (currency: string) => number | null; dropPercent: number };

function userContext(userId: string, rates: RateTable, now: number): UserCtx {
  const settings = getMoneySettings(userId);
  const summary = computeBudgets({ settings, items: listPurchases(userId), month: monthKey(now), rates });
  return { remainingIn: (c) => remainingIn(summary, c, rates), dropPercent: dealDropPercent(settings) };
}

async function checkOne(item: Item, ctx: UserCtx, rates: RateTable, now: number, fetchPrice = fetchCurrentPrice): Promise<CheckOutcome> {
  if (!item.sourceUrl) return { itemId: item.id, ok: false, error: "No product link.", failures: 0, paused: false };
  try {
    const seen = await fetchPrice(item.sourceUrl, item.currency);
    // Keep every series in the item's currency so history and deal maths compare like with like.
    const itemCur = normCurrency(item.currency) ?? seen.currency;
    const price = seen.currency === itemCur ? seen.price : convertWith(rates, seen.price, seen.currency, itemCur);
    if (price == null) throw new Error(`Can't convert ${seen.currency} to ${itemCur}.`);
    const rounded = Math.round(price * 100) / 100;

    const history = getPriceHistory(item.userId, [item.id], now - DEAL_WINDOW_MS).get(item.id) ?? [];
    db.insert(schema.priceChecks).values({ id: `pc_${crypto.randomUUID()}`, itemId: item.id, price: rounded, currency: itemCur, checkedAt: now }).run();
    db.update(schema.items)
      .set({ lastPrice: rounded, lastCheckedAt: now, ...(item.currency ? {} : { currency: itemCur }) })
      .where(eq(schema.items.id, item.id))
      .run();
    clearFailures(item.id);

    const deal = evaluateDeal({
      price: rounded,
      currency: itemCur,
      history,
      wishlistPrice: item.price,
      targetPrice: item.targetPrice,
      dropPercent: ctx.dropPercent,
      remaining: ctx.remainingIn(itemCur),
      isWishlisted: item.status === "wishlist",
      now,
    });
    let notified = false;
    if (deal.isDeal) {
      const name = item.name || item.category;
      const why = [
        deal.triggers.includes("drop") && deal.dropPct != null ? `${Math.round(deal.dropPct)}% off` : null,
        deal.triggers.includes("target") ? "at or below your target" : null,
      ].filter(Boolean).join(" · ");
      try {
        await notify(item.userId, {
          kind: "deal",
          title: `${name} dropped to ${formatMoney(rounded, itemCur)}`,
          body: `${why}${item.brand ? ` (${item.brand})` : ""}. It fits this month's budget.`,
          url: "/shop",
          dedupeKey: dealDedupeKey(item.id, rounded),
        });
        notified = true;
      } catch (e) {
        console.error("[prices] notify failed:", e);
      }
    }
    return { itemId: item.id, ok: true, price: rounded, currency: itemCur, previous: item.lastPrice, deal, notified };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const st = recordFailure(item.id, msg, now);
    return { itemId: item.id, ok: false, error: msg, failures: st.failures, paused: st.paused };
  }
}

function hostOf(u: string): string {
  try {
    return new URL(u).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export type RunOptions = {
  now?: number;
  userId?: string;
  sleep?: (ms: number) => Promise<void>;
  fetchPrice?: typeof fetchCurrentPrice;
};

/** Check every tracked wishlist item (all users, or one). Sequential with per-host politeness. */
export async function runPriceChecks(opts: RunOptions = {}): Promise<{ checked: number; failed: number; skipped: number; deals: number }> {
  const sleep = opts.sleep ?? sleepReal;
  const conds = [eq(schema.items.status, "wishlist"), eq(schema.items.priceTracking, true), isNotNull(schema.items.sourceUrl)];
  if (opts.userId) conds.push(eq(schema.items.userId, opts.userId));
  const tracked = db.select().from(schema.items).where(and(...conds)).orderBy(asc(schema.items.lastCheckedAt)).all();
  if (!opts.userId) pruneFailureRows(new Set(db.select({ id: schema.items.id }).from(schema.items).where(isNotNull(schema.items.sourceUrl)).all().map((r) => r.id)));
  const failures = getFailureStates(tracked.map((t) => t.id));
  const rates = await getRates();
  const ctxs = new Map<string, UserCtx>();
  const lastHit = new Map<string, number>();
  const res = { checked: 0, failed: 0, skipped: 0, deals: 0 };

  for (const item of tracked) {
    const now = opts.now ?? Date.now();
    const f = failures.get(item.id);
    if (f?.paused && f.lastAttemptAt != null && now - f.lastAttemptAt < PAUSED_RETRY_MS) {
      res.skipped++;
      continue;
    }
    const host = hostOf(item.sourceUrl!);
    if (lastHit.size) {
      const since = Date.now() - (lastHit.get(host) ?? 0);
      await sleep(Math.max(BETWEEN_REQUESTS_MS, lastHit.has(host) ? PER_HOST_DELAY_MS - since : 0));
    }
    let ctx = ctxs.get(item.userId);
    if (!ctx) ctxs.set(item.userId, (ctx = userContext(item.userId, rates, now)));
    const out = await checkOne(item, ctx, rates, now, opts.fetchPrice);
    lastHit.set(host, Date.now());
    if (out.ok) {
      res.checked++;
      if (out.notified) res.deals++;
    } else res.failed++;
  }
  return res;
}

/** "Check now" from the Shop screen: clears a paused state and checks one item immediately. */
export async function checkItemNow(userId: string, itemId: string): Promise<CheckOutcome> {
  const item = db.select().from(schema.items).where(and(eq(schema.items.userId, userId), eq(schema.items.id, itemId))).get();
  if (!item) return { itemId, ok: false, error: "Item not found.", failures: 0, paused: false };
  clearFailures(itemId);
  const rates = await getRates();
  const now = Date.now();
  return checkOne(item, userContext(userId, rates, now), rates, now);
}
