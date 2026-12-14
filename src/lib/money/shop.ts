import "server-only";
/** Assembles everything the Shop screen needs in one pass. */
import { listItems, type Item } from "@/lib/wardrobe/queries";
import { computeBudgets, dealDropPercent, homeCurrency, budgetMode, monthKey, remainingIn } from "./budget-core";
import { getMoneySettings, listPurchases } from "./budget";
import { evaluateDeal } from "./deal";
import { getRates } from "./fx";
import { gapSuggestions, wishlistUnlocks } from "./gaps";
import { computeInsights } from "./insights-core";
import { getFailureStates, getPriceHistory } from "./prices";
import type { ItemLite, ShopData, WishlistEntry } from "./dto";
import { fragranceBudget } from "@/lib/stores/service";

const HISTORY_MS = 90 * 24 * 60 * 60 * 1000;

export const toLite = (i: Item): ItemLite => ({
  id: i.id,
  name: i.name,
  brand: i.brand,
  category: i.category,
  categoryGroup: i.categoryGroup,
  colors: i.colors,
  cutoutImage: i.cutoutImage,
  originalImage: i.originalImage,
  price: i.price,
  currency: i.currency,
  wearCount: i.wearCount,
});

export async function getShopData(userId: string, now = Date.now()): Promise<ShopData> {
  const rates = await getRates();
  const settings = getMoneySettings(userId);
  const rows = listItems(userId, { status: ["owned", "wishlist"] });
  const owned = rows.filter((r) => r.status === "owned");
  const wish = rows.filter((r) => r.status === "wishlist");

  const budget = computeBudgets({ settings, items: listPurchases(userId), month: monthKey(now), rates });
  const drop = dealDropPercent(settings);
  const history = getPriceHistory(userId, wish.map((w) => w.id), now - HISTORY_MS);
  const failures = getFailureStates(wish.map((w) => w.id));
  const unlocks = wishlistUnlocks(userId, { owned, wishlist: wish });

  const wishlist: WishlistEntry[] = wish.map((w) => {
    const h = history.get(w.id) ?? [];
    const cur = w.currency ?? h.at(-1)?.currency ?? null;
    const prior = w.lastCheckedAt != null ? h.filter((p) => p.checkedAt < w.lastCheckedAt!) : h;
    const deal =
      w.lastPrice != null && cur
        ? evaluateDeal({
            price: w.lastPrice,
            currency: cur,
            history: prior,
            wishlistPrice: w.price,
            targetPrice: w.targetPrice,
            dropPercent: drop,
            remaining: remainingIn(budget, cur, rates),
            isWishlisted: true,
            now,
          })
        : null;
    const f = failures.get(w.id);
    return {
      ...toLite(w),
      currency: cur,
      sourceUrl: w.sourceUrl,
      lastPrice: w.lastPrice,
      lastCheckedAt: w.lastCheckedAt,
      targetPrice: w.targetPrice,
      priceTracking: w.priceTracking,
      history: h.filter((p) => !cur || p.currency === cur).map((p) => ({ price: p.price, checkedAt: p.checkedAt })),
      unlocks: unlocks.get(w.id)?.count ?? 0,
      deal,
      failure: f ? { failures: f.failures, lastError: f.lastError, paused: f.paused } : null,
    };
  });

  const gaps = await gapSuggestions(userId, { owned, limit: 4 });
  const insights = computeInsights({ items: owned, now, rates, homeCurrency: homeCurrency(settings) });

  return {
    now,
    budget,
    rates: { base: rates.base, rates: rates.rates, source: rates.source, fetchedAt: rates.fetchedAt, warning: rates.warning },
    settings: {
      budgets: { INR: settings.budgets?.INR, CAD: settings.budgets?.CAD },
      budgetMode: budgetMode(settings),
      homeCurrency: homeCurrency(settings),
      dealDropPercent: drop,
      fragrance: (({ currency, monthly, perBottle, designer, caps, spent, defaults }) => ({ currency, monthly, perBottle, designer, caps, spent, defaults }))(fragranceBudget(userId, now)),
    },
    wishlist,
    gaps,
    insights,
    owned: Object.fromEntries(owned.map((o) => [o.id, toLite(o)])),
  };
}
