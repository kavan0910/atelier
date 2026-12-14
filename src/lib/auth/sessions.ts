import "server-only";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { eq, lt } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { SESSION_COOKIE, SESSION_TTL_MS } from "./constants";
import { generateSessionToken, hashSessionToken, isSessionExpired, looksLikeToken, sessionExpiry, shouldRefreshSession } from "./tokens";
import { isSecureRequest } from "./request";

export type SessionUser = { id: string; email: string; displayName: string };

export async function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: await isSecureRequest(),
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  };
}

/** Create a DB session and set the cookie. Route Handlers / Server Actions only. */
export async function createSession(userId: string): Promise<void> {
  const token = generateSessionToken();
  const now = Date.now();
  db.delete(schema.sessions).where(lt(schema.sessions.expiresAt, now)).run(); // opportunistic cleanup
  db.insert(schema.sessions).values({ id: hashSessionToken(token), userId, expiresAt: sessionExpiry(now) }).run();
  (await cookies()).set(SESSION_COOKIE, token, await sessionCookieOptions());
}

/**
 * Validate the session cookie against the DB. Slides the DB expiry (the proxy slides the cookie).
 * Safe to call from Server Components (never writes cookies).
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!looksLikeToken(token)) return null;
  // Request-time only: this reads the clock and may write (sliding expiry), so it must never run while
  // Next.js prerenders an App Shell/prefetch with the cookie ("unstable value Date.now()" errors).
  await connection();
  const id = hashSessionToken(token);
  const row = db
    .select({ s: schema.sessions, u: schema.users })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(eq(schema.sessions.id, id))
    .get();
  if (!row) return null;
  const now = Date.now();
  if (isSessionExpired(row.s.expiresAt, now)) {
    db.delete(schema.sessions).where(eq(schema.sessions.id, id)).run();
    return null;
  }
  // Temporary logins stop the moment they expire; expired ones are deleted in the background.
  const { isExpiredTemp, sweepExpiredTemps } = await import("./temp-accounts");
  void sweepExpiredTemps(now).catch(() => undefined);
  if (isExpiredTemp(row.u.id, now)) {
    db.delete(schema.sessions).where(eq(schema.sessions.userId, row.u.id)).run();
    return null;
  }
  if (shouldRefreshSession(row.s.expiresAt, now)) {
    db.update(schema.sessions).set({ expiresAt: sessionExpiry(now) }).where(eq(schema.sessions.id, id)).run();
  }
  return { id: row.u.id, email: row.u.email, displayName: row.u.displayName };
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) db.delete(schema.sessions).where(eq(schema.sessions.id, hashSessionToken(token))).run();
  jar.delete(SESSION_COOKIE);
}
