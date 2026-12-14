import "server-only";
/**
 * STABLE wardrobe API for other workstreams (stylist, today, plan). All functions are scoped to a userId —
 * get it from `requireUser()`. Synchronous (better-sqlite3); in Server Components call `await connection()` first.
 */
import { db } from "@/lib/db/client";
import * as core from "./core";
import type { Item, ItemFilters, NewItemInput, ItemUpdate } from "./core";

export type { Item, ItemFilters, NewItemInput, ItemUpdate };

export const listItems = (userId: string, filters?: ItemFilters): Item[] => core.listItems(db, userId, filters);
export const getItem = (userId: string, id: string): Item | undefined => core.getItem(db, userId, id);
export const getItems = (userId: string, ids: string[]): Item[] => core.getItems(db, userId, ids);
/** Owned + clean items: the stylist's candidate pool. */
export const getOwnedCleanItems = (userId: string): Item[] => core.getOwnedCleanItems(db, userId);
export const listPending = (userId: string): Item[] => core.listItems(db, userId, { status: "pending_review" });
export const createItem = (userId: string, input: NewItemInput): Item => core.createItem(db, userId, input);
export const updateItem = (userId: string, id: string, patch: ItemUpdate): Item | undefined => core.updateItem(db, userId, id, patch);
export const deleteItemRow = (userId: string, id: string): Item | undefined => core.deleteItem(db, userId, id);
/**
 * Mark items worn on `date` (Date | epoch ms | "YYYY-MM-DD"; default now). Bumps wearCount, sets wornAt;
 * tops/bottoms/ethnic/activewear → laundry, outerwear/footwear/accessories/jewellery/watch/bag stay clean.
 */
export const markWorn = (userId: string, itemIds: string[], date?: Date | number | string): Item[] =>
  core.markWorn(db, userId, itemIds, date);
export const markClean = (userId: string, itemIds: string[]): Item[] => core.markClean(db, userId, itemIds);
export const groupAsSet = (userId: string, itemIds: string[]): string => core.groupAsSet(db, userId, itemIds);
export const ungroup = (userId: string, itemIds: string[]): void => core.ungroup(db, userId, itemIds);
export const getSetMembers = (userId: string, setId: string): Item[] => core.getSetMembers(db, userId, setId);
