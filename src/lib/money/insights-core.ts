/**
 * Cost-per-wear, dormant pieces, duplicates and declutter suggestions — pure (SPEC §10).
 * Cross-currency rankings convert into `homeCurrency` with the given rates table.
 */
import type { CategoryGroup, Color } from "../db/schema";
import { colorFamily } from "../wardrobe/color";
import { convertWith, normCurrency, type RateTable } from "./currency";

export const DORMANT_DAYS = 180;
/** New pieces get this long before "never worn" applies. */
export const NEVER_WORN_GRACE_DAYS = 30;
const DAY = 86_400_000;

export type InsightItem = {
  id: string;
  name: string;
  category: string;
  categoryGroup: CategoryGroup;
  colors: Color[];
  status: string;
  price: number | null;
  currency: string | null;
  wearCount: number;
  wornAt: number | null;
  purchasedAt: number | null;
  createdAt: number;
  formality: number;
  occasions: string[];
  condition?: string | null;
  cutoutImage?: string | null;
  originalImage?: string | null;
};

export type CpwRow = { id: string; cpw: number; currency: string; cpwHome: number | null; wears: number; price: number };
export type DeclutterAction = "donate" | "sell" | "keep";
export type DeclutterSuggestion = { id: string; action: DeclutterAction; reasons: string[] };
export type DuplicateGroup = { key: string; label: string; ids: string[]; keepId: string };

export type Insights = {
  homeCurrency: string;
  costPerWear: { best: CpwRow[]; worst: CpwRow[] };
  neverWorn: string[];
  dormant: string[];
  duplicates: DuplicateGroup[];
  declutter: DeclutterSuggestion[];
  valueByCurrency: { currency: string; total: number; count: number }[];
  /** Total wardrobe value converted into home currency (null if nothing convertible). */
  valueHome: number | null;
  ownedCount: number;
};

export function costPerWear(it: Pick<InsightItem, "price" | "wearCount">): number | null {
  if (it.price == null || !(it.price >= 0)) return null;
  return it.price / Math.max(1, it.wearCount);
}

const isFestive = (it: InsightItem) => it.formality >= 5 || it.occasions.some((o) => /wedding|celebration|festive|puja/i.test(o));
const ageDays = (it: InsightItem, now: number) => (now - (it.purchasedAt ?? it.createdAt)) / DAY;

function familyOf(it: InsightItem): string {
  const c = it.colors[0];
  return (c && colorFamily(c.hex)) || c?.name?.toLowerCase() || "unknown";
}

export function findDuplicates(items: readonly InsightItem[]): DuplicateGroup[] {
  const groups = new Map<string, InsightItem[]>();
  for (const it of items) {
    if (it.categoryGroup === "jewellery" || it.categoryGroup === "accessory") continue; // collections, not duplicates
    const key = `${it.category.trim().toLowerCase()}|${familyOf(it)}`;
    const arr = groups.get(key) ?? [];
    arr.push(it);
    groups.set(key, arr);
  }
  const out: DuplicateGroup[] = [];
  for (const [key, arr] of groups) {
    if (arr.length < 2) continue;
    const sorted = [...arr].sort((a, b) => b.wearCount - a.wearCount || (b.wornAt ?? 0) - (a.wornAt ?? 0) || a.id.localeCompare(b.id));
    const [cat, fam] = key.split("|");
    out.push({ key, label: `${arr.length} ${fam} ${cat}${/s$/.test(cat) ? "" : "s"}`, ids: sorted.map((i) => i.id), keepId: sorted[0].id });
  }
  return out.sort((a, b) => b.ids.length - a.ids.length || a.key.localeCompare(b.key));
}

export function computeInsights(input: { items: readonly InsightItem[]; now: number; rates: RateTable; homeCurrency: string; sellThresholdHome?: number; limit?: number }): Insights {
  const { now, rates } = input;
  const home = normCurrency(input.homeCurrency) ?? "CAD";
  const limit = input.limit ?? 5;
  const owned = input.items.filter((i) => i.status === "owned");
  const toHome = (amt: number, cur: string | null) => (cur ? convertWith(rates, amt, cur, home) : null);
  // Default resale threshold ≈ CA$60.
  const sellThreshold = input.sellThresholdHome ?? convertWith(rates, 60, "CAD", home) ?? 60;

  const rows: CpwRow[] = [];
  for (const it of owned) {
    const cur = normCurrency(it.currency);
    const cpw = costPerWear(it);
    if (cpw == null || !cur || !it.price) continue;
    rows.push({ id: it.id, cpw, currency: cur, cpwHome: toHome(cpw, cur), wears: it.wearCount, price: it.price });
  }
  const ranked = rows.filter((r) => r.cpwHome != null);
  const best = ranked.filter((r) => r.wears > 0).sort((a, b) => a.cpwHome! - b.cpwHome! || a.id.localeCompare(b.id)).slice(0, limit);
  const bestIds = new Set(best.map((b) => b.id));
  const worst = ranked.filter((r) => !bestIds.has(r.id)).sort((a, b) => b.cpwHome! - a.cpwHome! || a.id.localeCompare(b.id)).slice(0, limit);

  const neverWorn = owned.filter((i) => i.wearCount === 0 && ageDays(i, now) >= NEVER_WORN_GRACE_DAYS).map((i) => i.id);
  const dormant = owned.filter((i) => i.wearCount > 0 && i.wornAt != null && now - i.wornAt >= DORMANT_DAYS * DAY).map((i) => i.id);
  const duplicates = findDuplicates(owned);

  const byId = new Map(owned.map((i) => [i.id, i]));
  const reasons = new Map<string, string[]>();
  const add = (id: string, r: string) => reasons.set(id, [...(reasons.get(id) ?? []), r]);
  for (const id of neverWorn) add(id, `Never worn in ${Math.floor(ageDays(byId.get(id)!, now))} days`);
  for (const id of dormant) add(id, `Not worn in ${Math.floor((now - byId.get(id)!.wornAt!) / DAY)} days`);
  for (const d of duplicates) {
    const keep = byId.get(d.keepId)!;
    for (const id of d.ids) if (id !== d.keepId) add(id, `One of ${d.label}. Your ${keep.name || keep.category} gets worn more`);
  }

  const declutter: DeclutterSuggestion[] = [];
  for (const [id, rs] of reasons) {
    const it = byId.get(id)!;
    let action: DeclutterAction;
    const value = it.price != null ? toHome(it.price, normCurrency(it.currency)) : null;
    const worn = /worn|poor|fair|damaged|torn/i.test(it.condition ?? "");
    if (isFestive(it)) {
      action = "keep";
      rs.push("Occasion pieces rest long by design");
    } else if (value != null && value >= sellThreshold && !worn && it.wearCount <= 3) {
      action = "sell";
      rs.push("Still worth reselling");
    } else action = "donate";
    declutter.push({ id, action, reasons: rs });
  }
  const order: Record<DeclutterAction, number> = { sell: 0, donate: 1, keep: 2 };
  declutter.sort((a, b) => order[a.action] - order[b.action] || b.reasons.length - a.reasons.length || a.id.localeCompare(b.id));

  const value = new Map<string, { total: number; count: number }>();
  let valueHome: number | null = null;
  for (const it of owned) {
    const cur = normCurrency(it.currency);
    if (it.price == null || !cur) continue;
    const e = value.get(cur) ?? { total: 0, count: 0 };
    e.total += it.price;
    e.count++;
    value.set(cur, e);
    const h = toHome(it.price, cur);
    if (h != null) valueHome = (valueHome ?? 0) + h;
  }

  return {
    homeCurrency: home,
    costPerWear: { best, worst },
    neverWorn,
    dormant,
    duplicates,
    declutter,
    valueByCurrency: [...value.entries()].map(([currency, v]) => ({ currency, ...v })).sort((a, b) => a.currency.localeCompare(b.currency)),
    valueHome,
    ownedCount: owned.length,
  };
}
