/** Client-safe shapes the Shop screen receives from the server. */
import type { CategoryGroup, Color } from "../db/schema";
import type { BudgetSummary } from "./budget-core";
import type { DealResult } from "./deal";
import type { RatesSource, RateTable } from "./currency";
import type { GapSuggestion } from "./gaps-core";
import type { Insights } from "./insights-core";

export type PricePointDTO = { price: number; checkedAt: number };

export type ItemLite = {
  id: string;
  name: string;
  brand: string | null;
  category: string;
  categoryGroup: CategoryGroup;
  colors: Color[];
  cutoutImage: string | null;
  originalImage: string | null;
  price: number | null;
  currency: string | null;
  wearCount: number;
};

export type WishlistEntry = ItemLite & {
  sourceUrl: string | null;
  lastPrice: number | null;
  lastCheckedAt: number | null;
  targetPrice: number | null;
  priceTracking: boolean;
  history: PricePointDTO[];
  unlocks: number;
  deal: DealResult | null;
  failure: { failures: number; lastError: string | null; paused: boolean } | null;
};

export type GapDTO = GapSuggestion & { headline: string; why: string };

export type BudgetSettingsDTO = {
  budgets: { INR?: number; CAD?: number };
  budgetMode: "separate" | "converted";
  homeCurrency: string;
  dealDropPercent: number;
  /** Fragrance & caps: monthly perfume budget, most per bottle and per cap (null = usual limit), spent this month. */
  fragrance: { currency: "INR" | "CAD"; monthly: number | null; perBottle: number | null; designer: number | null; caps: number | null; spent: number; defaults: { perBottle: number; designer: number; caps: number } };
};

export type ShopData = {
  now: number;
  budget: BudgetSummary;
  rates: RateTable & { source: RatesSource; fetchedAt: number; warning?: string };
  settings: BudgetSettingsDTO;
  wishlist: WishlistEntry[];
  gaps: GapDTO[];
  insights: Insights;
  /** Owned items referenced by insights and gap examples. */
  owned: Record<string, ItemLite>;
};
