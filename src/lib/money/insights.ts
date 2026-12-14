import "server-only";
/** Cost-per-wear & declutter insights for a user (pure engine in ./insights-core.ts). */
import { listItems } from "@/lib/wardrobe/queries";
import { homeCurrency } from "./budget-core";
import { getMoneySettings } from "./budget";
import { getRates } from "./fx";
import { computeInsights, type Insights } from "./insights-core";

export * from "./insights-core";

export async function getInsights(userId: string, now = Date.now()): Promise<Insights> {
  const rates = await getRates();
  const items = listItems(userId, { status: "owned" });
  return computeInsights({ items, now, rates, homeCurrency: homeCurrency(getMoneySettings(userId)) });
}
