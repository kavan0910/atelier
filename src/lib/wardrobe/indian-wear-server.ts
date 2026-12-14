import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { INDIAN_GROUPS, indianWearState, type IndianWearState } from "./indian-wear";

/** Effective "Include Indian wear" state for a user: the saved setting OR 2+ owned ethnic pieces. */
export function getIndianWear(userId: string): IndianWearState {
  const p = db.select({ settings: schema.profiles.settings }).from(schema.profiles).where(eq(schema.profiles.userId, userId)).get();
  const row = db
    .select({ n: sql<number>`count(*)` })
    .from(schema.items)
    .where(and(eq(schema.items.userId, userId), eq(schema.items.status, "owned"), inArray(schema.items.categoryGroup, [...INDIAN_GROUPS])))
    .get();
  return indianWearState(p?.settings?.includeIndianWear, Number(row?.n ?? 0));
}
