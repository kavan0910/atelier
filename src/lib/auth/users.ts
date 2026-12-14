import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, count, eq, ne } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { DEV_USER_ID, devAutologinEnabled, signupPolicy } from "./constants";

/** Real accounts (the dev-autologin stub user does not count as an owner). */
export function ownerCount(): number {
  return db.select({ n: count() }).from(schema.users).where(ne(schema.users.id, DEV_USER_ID)).get()?.n ?? 0;
}

/**
 * How a new account can be made right now: "open" (anyone: first run, or ATELIER_ALLOW_SIGNUP=1), "invite" (with a
 * one-time code from the owner: the default once the owner exists) or "closed" (ATELIER_ALLOW_SIGNUP=0).
 */
export function signupMode(): "open" | "invite" | "closed" {
  const policy = signupPolicy();
  if (policy === "closed") return "closed";
  if (policy === "open" || ownerCount() === 0) return "open";
  return "invite";
}

/** Anyone can sign up without an invite code. */
export function signupOpen(): boolean {
  return signupMode() === "open";
}

/** The owner: the first account made. Only the owner makes invite codes. (Dev autologin: the stub user until then.) */
export function ownerId(): string | null {
  const first = db.select({ id: schema.users.id }).from(schema.users).where(ne(schema.users.id, DEV_USER_ID)).orderBy(asc(schema.users.createdAt), asc(schema.users.id)).limit(1).get();
  return first?.id ?? (devAutologinEnabled() ? DEV_USER_ID : null);
}

export const isOwner = (userId: string) => ownerId() === userId;

export function findUserByEmail(email: string) {
  return db
    .select()
    .from(schema.users)
    .where(and(eq(schema.users.email, email.trim().toLowerCase()), ne(schema.users.id, DEV_USER_ID)))
    .get();
}

export function findUserById(id: string) {
  return db.select().from(schema.users).where(eq(schema.users.id, id)).get();
}

export function createUser(input: { email: string; displayName: string; passwordHash: string | null }) {
  const id = randomUUID();
  db.transaction((tx) => {
    tx.insert(schema.users)
      .values({ id, email: input.email.trim().toLowerCase(), displayName: input.displayName.trim(), passwordHash: input.passwordHash })
      .run();
    tx.insert(schema.profiles).values({ userId: id }).onConflictDoNothing().run();
  });
  return id;
}
