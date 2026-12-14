/** Client-safe item type + filter logic shared by server queries and the wardrobe screen. */
import type { items, CategoryGroup, ItemStatus, LaundryState } from "../db/schema";
import { colorFamily } from "./color";

export type Item = typeof items.$inferSelect;

export const arr = <T,>(v: T | T[] | undefined): T[] | undefined => (v === undefined ? undefined : Array.isArray(v) ? v : [v]);

export type ItemFilters = {
  /** Defaults to ["owned"]. */
  status?: ItemStatus | ItemStatus[];
  categoryGroup?: CategoryGroup | CategoryGroup[];
  /** Colour family id (see color.ts) or exact colour name. */
  color?: string;
  occasion?: string;
  season?: string;
  laundry?: LaundryState | LaundryState[];
  /** Free-text search across name, category, brand, fabric, colours. */
  q?: string;
};


/** Pure in-memory filter, shared by the server query and the client wardrobe screen. */
export function matchesFilters(item: Item, f: Omit<ItemFilters, "status">): boolean {
  const groups = arr(f.categoryGroup);
  if (groups?.length && !groups.includes(item.categoryGroup)) return false;
  const laundry = arr(f.laundry);
  if (laundry?.length && !laundry.includes(item.laundry)) return false;
  if (f.occasion && !item.occasions.includes(f.occasion)) return false;
  if (f.season && !item.seasons.includes(f.season)) return false;
  if (f.color) {
    const c = f.color.toLowerCase();
    const hit = item.colors.some((col) => colorFamily(col.hex) === c || col.name.toLowerCase() === c);
    if (!hit) return false;
  }
  if (f.q) {
    const hay = [item.name, item.category, item.subcategory, item.brand, item.fabric, item.pattern, ...item.colors.map((c) => c.name), ...item.embellishment, ...item.occasions]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (!f.q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w))) return false;
  }
  return true;
}

