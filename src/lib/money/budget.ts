import "server-only";
/**
 * Budgets (SPEC §10) bound to the app DB. Pure math lives in ./budget-core.ts.
 *
 *   await getBudgetSummary(userId)                 // meters for this month
 *   await remaining(userId, "INR")                 // number | null (null = no budget set)
 *   markPurchased(userId, itemId, 2499, "INR")     // wishlist → owned, counts against the month
 */
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { getProfile } from "@/lib/auth/profile";
import { normCurrency } from "./currency";
import { computeBudgets, monthKey, remainingIn, type BudgetSummary, type MoneySettings, type SpendItem } from "./budget-core";
import { getRates } from "./fx";

export * from "./budget-core";

export function getMoneySettings(userId: string): MoneySettings {
  return (getProfile(userId).settings ?? {}) as MoneySettings;
}

/** Owned items with a purchase date (the only rows that count towards spend). */
export function listPurchases(userId: string): SpendItem[] {
  return db
    .select({ status: schema.items.status, price: schema.items.price, currency: schema.items.currency, purchasedAt: schema.items.purchasedAt })
    .from(schema.items)
    .where(and(eq(schema.items.userId, userId), eq(schema.items.status, "owned")))
    .all()
    .filter((r) => r.purchasedAt != null);
}

export async function getBudgetSummary(userId: string, month: string = monthKey(Date.now())): Promise<BudgetSummary> {
  const rates = await getRates();
  return computeBudgets({ settings: getMoneySettings(userId), items: listPurchases(userId), month, rates });
}

/** Remaining budget for `currency` in `month` (converted mode: the home budget converted). null = unbudgeted. */
export async function remaining(userId: string, currency: string, month: string = monthKey(Date.now())): Promise<number | null> {
  const rates = await getRates();
  const summary = computeBudgets({ settings: getMoneySettings(userId), items: listPurchases(userId), month, rates });
  return remainingIn(summary, currency, rates);
}

export class PurchaseError extends Error {}

/**
 * Wishlist → owned. Sets price/currency/purchasedAt (so it counts against that month's budget) and stops
 * price tracking. Also accepts an already-owned item (records/edits its purchase).
 */
export function markPurchased(userId: string, itemId: string, price: number, currency: string, date: Date | number = Date.now()) {
  const cur = normCurrency(currency);
  if (!cur) throw new PurchaseError("Unknown currency.");
  if (!Number.isFinite(price) || price < 0) throw new PurchaseError("Price must be zero or more.");
  const at = typeof date === "number" ? date : date.getTime();
  if (!Number.isFinite(at)) throw new PurchaseError("Invalid purchase date.");
  const item = db.select().from(schema.items).where(and(eq(schema.items.userId, userId), eq(schema.items.id, itemId))).get();
  if (!item) throw new PurchaseError("Item not found.");
  if (item.status !== "wishlist" && item.status !== "owned") throw new PurchaseError("Only wishlist or owned items can be purchased.");
  db.update(schema.items)
    .set({ status: "owned", price, currency: cur, purchasedAt: at, priceTracking: false, ...(item.status === "wishlist" ? { laundry: "clean" as const } : {}) })
    .where(and(eq(schema.items.userId, userId), eq(schema.items.id, itemId)))
    .run();
  return db.select().from(schema.items).where(eq(schema.items.id, itemId)).get()!;
}
