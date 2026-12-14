/**
 * Wardrobe queries parameterised by a Drizzle DB handle, so they can be unit-tested against an
 * in-memory SQLite and reused by the seed script. App code should import from `./queries`
 * (which binds the app DB) rather than from here.
 */
import { and, desc, eq, inArray } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "../db/schema";
import { items } from "../db/schema";
import { laundryAfterWear } from "./constants";
import { arr, matchesFilters, type ItemFilters, type Item } from "./filters";
import type { ItemCreate, ItemPatch } from "./schemas";

export type Db = BetterSQLite3Database<typeof schema>;
export type { Item, ItemFilters };
export { matchesFilters };

export function newId(prefix = "itm"): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}


export function listItems(db: Db, userId: string, filters: ItemFilters = {}): Item[] {
  const statuses = arr(filters.status) ?? ["owned"];
  const rows = db
    .select()
    .from(items)
    .where(and(eq(items.userId, userId), inArray(items.status, statuses)))
    .orderBy(desc(items.createdAt))
    .all();
  return rows.filter((r) => matchesFilters(r, filters));
}

export function getItem(db: Db, userId: string, id: string): Item | undefined {
  return db.select().from(items).where(and(eq(items.userId, userId), eq(items.id, id))).get();
}

export function getItems(db: Db, userId: string, ids: string[]): Item[] {
  if (!ids.length) return [];
  return db.select().from(items).where(and(eq(items.userId, userId), inArray(items.id, ids))).all();
}

/** Owned, clean items — the pool the stylist may draw from. */
export function getOwnedCleanItems(db: Db, userId: string): Item[] {
  return db
    .select()
    .from(items)
    .where(and(eq(items.userId, userId), eq(items.status, "owned"), eq(items.laundry, "clean")))
    .orderBy(desc(items.createdAt))
    .all();
}

export type NewItemInput = ItemCreate & {
  id?: string;
  originalImage?: string | null;
  cutoutImage?: string | null;
  aiConfidence?: number | null;
  createdAt?: number;
};

export function createItem(db: Db, userId: string, input: NewItemInput): Item {
  const id = input.id ?? newId();
  db.insert(items)
    .values({ ...input, id, userId, status: input.status ?? "pending_review", name: input.name ?? "" })
    .run();
  return getItem(db, userId, id)!;
}

export type ItemUpdate = ItemPatch & { originalImage?: string | null; cutoutImage?: string | null; wornAt?: number | null };

export function updateItem(db: Db, userId: string, id: string, patch: ItemUpdate): Item | undefined {
  const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  if (Object.keys(clean).length) {
    db.update(items).set(clean).where(and(eq(items.userId, userId), eq(items.id, id))).run();
  }
  return getItem(db, userId, id);
}

/** Deletes and returns the removed row (callers clean up its files). */
export function deleteItem(db: Db, userId: string, id: string): Item | undefined {
  const row = getItem(db, userId, id);
  if (!row) return undefined;
  db.delete(items).where(and(eq(items.userId, userId), eq(items.id, id))).run();
  if (row.setId) dissolveSetIfSingleton(db, userId, row.setId);
  return row;
}

function toEpoch(date: Date | number | string | undefined): number {
  if (date === undefined) return Date.now();
  if (date instanceof Date) return date.getTime();
  if (typeof date === "number") return date;
  // YYYY-MM-DD → local noon, so the day never shifts across time zones.
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12).getTime();
  const t = Date.parse(date);
  return Number.isNaN(t) ? Date.now() : t;
}

/**
 * Record that items were worn on `date`. Bumps wearCount, sets wornAt and moves laundry per group:
 * tops/bottoms/one-pieces/ethnic/activewear → "laundry"; outerwear/footwear/accessories/jewellery/watch/bag stay "clean".
 */
export function markWorn(db: Db, userId: string, itemIds: string[], date?: Date | number | string): Item[] {
  const when = toEpoch(date);
  const rows = getItems(db, userId, itemIds);
  db.transaction((tx) => {
    for (const r of rows) {
      tx.update(items)
        .set({
          wearCount: r.wearCount + 1,
          wornAt: Math.max(r.wornAt ?? 0, when),
          laundry: laundryAfterWear(r.categoryGroup),
        })
        .where(and(eq(items.userId, userId), eq(items.id, r.id)))
        .run();
    }
  });
  return getItems(db, userId, itemIds);
}

export function markClean(db: Db, userId: string, itemIds: string[]): Item[] {
  if (!itemIds.length) return [];
  db.update(items).set({ laundry: "clean" }).where(and(eq(items.userId, userId), inArray(items.id, itemIds))).run();
  return getItems(db, userId, itemIds);
}

/** Group items into an Indian set (kurta + churidar + dupatta…). Items stay individually mixable. */
export function groupAsSet(db: Db, userId: string, itemIds: string[]): string {
  const rows = getItems(db, userId, itemIds);
  const existing = rows.find((r) => r.setId)?.setId;
  const setId = existing ?? newId("set");
  db.update(items).set({ setId }).where(and(eq(items.userId, userId), inArray(items.id, rows.map((r) => r.id)))).run();
  return setId;
}

export function ungroup(db: Db, userId: string, itemIds: string[]): void {
  const rows = getItems(db, userId, itemIds);
  db.update(items).set({ setId: null }).where(and(eq(items.userId, userId), inArray(items.id, itemIds))).run();
  for (const s of new Set(rows.map((r) => r.setId).filter((x): x is string => !!x))) dissolveSetIfSingleton(db, userId, s);
}

function dissolveSetIfSingleton(db: Db, userId: string, setId: string) {
  const members = db.select({ id: items.id }).from(items).where(and(eq(items.userId, userId), eq(items.setId, setId))).all();
  if (members.length === 1) db.update(items).set({ setId: null }).where(eq(items.id, members[0].id)).run();
}

export function getSetMembers(db: Db, userId: string, setId: string): Item[] {
  return db.select().from(items).where(and(eq(items.userId, userId), eq(items.setId, setId))).all();
}
