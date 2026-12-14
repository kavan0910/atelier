import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";

export type Profile = typeof schema.profiles.$inferSelect;

export function getProfile(userId: string): Profile {
  const p = db.select().from(schema.profiles).where(eq(schema.profiles.userId, userId)).get();
  if (p) return p;
  db.insert(schema.profiles).values({ userId }).onConflictDoNothing().run();
  return db.select().from(schema.profiles).where(eq(schema.profiles.userId, userId)).get()!;
}

export function updateProfile(userId: string, patch: Partial<Omit<Profile, "userId">>): Profile {
  getProfile(userId);
  db.update(schema.profiles).set({ ...patch, updatedAt: Date.now() }).where(eq(schema.profiles.userId, userId)).run();
  return getProfile(userId);
}
