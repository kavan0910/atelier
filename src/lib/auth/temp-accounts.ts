import "server-only";
/**
 * Temporary logins the owner hands out: a ready-made username and password that work for a set time (24 hours by
 * default) and then expire by themselves. At expiry the login stops working at once (every request checks), and the
 * account is deleted with all its data: lazily, at most a minute later, by the next request that sweeps.
 *
 *   createTempAccount(ownerId, { hours, name })  // → { userId, username, password, expiresAt } (password shown once)
 *   tempExpiry(userId)                            // → expiresAt | null (not temporary)
 *   isExpiredTemp(userId), sweepExpiredTemps()
 */
import { randomInt, randomUUID } from "node:crypto";
import { eq, lt } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { hashPassword } from "./password";
import { INVITE_ALPHABET } from "./invite-code";
import { removeMember } from "./invites";
import { TEMP_ACCOUNTS_DDL } from "./ddl";

export const TEMP_HOURS = [1, 24, 72] as const;
export const DEFAULT_TEMP_HOURS = 24;
export const TEMP_DOMAIN = "atelier.guest";

const g = globalThis as unknown as { __atelierTempDdl?: boolean; __atelierTempSweep?: number };
function ensureTable() {
  if (g.__atelierTempDdl) return;
  (db as unknown as { $client: { exec: (sql: string) => void } }).$client.exec(TEMP_ACCOUNTS_DDL);
  g.__atelierTempDdl = true;
}
const T = schema.tempAccounts;

const pick = (n: number) => Array.from({ length: n }, () => INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)]).join("");

export async function createTempAccount(ownerId: string, opts: { hours?: number; name?: string } = {}, now = Date.now()) {
  ensureTable();
  const hours = (TEMP_HOURS as readonly number[]).includes(opts.hours ?? -1) ? opts.hours! : DEFAULT_TEMP_HOURS;
  const userId = randomUUID();
  const username = `guest-${pick(6).toLowerCase()}@${TEMP_DOMAIN}`;
  const password = `${pick(4)}-${pick(4)}-${pick(4)}`; // ~60 bits
  const passwordHash = await hashPassword(password);
  const expiresAt = now + hours * 3_600_000;
  const name = opts.name?.trim().slice(0, 80) || "Guest";
  db.transaction((tx) => {
    tx.insert(schema.users).values({ id: userId, email: username, displayName: name, passwordHash, createdAt: now }).run();
    tx.insert(schema.profiles).values({ userId }).onConflictDoNothing().run();
    tx.insert(T).values({ userId, createdBy: ownerId, createdAt: now, expiresAt }).run();
  });
  return { userId, username, password, expiresAt };
}

export function tempExpiry(userId: string): number | null {
  ensureTable();
  return db.select({ e: T.expiresAt }).from(T).where(eq(T.userId, userId)).get()?.e ?? null;
}

export function isExpiredTemp(userId: string, now = Date.now()): boolean {
  const e = tempExpiry(userId);
  return e != null && e <= now;
}

/** All temporary accounts' expiry times, by user id. */
export function tempExpiries(): Map<string, number> {
  ensureTable();
  return new Map(db.select().from(T).all().map((r) => [r.userId, r.expiresAt]));
}

/** Delete every expired temporary account and its data. Runs at most once a minute unless forced. */
export async function sweepExpiredTemps(now = Date.now(), force = false): Promise<number> {
  if (!force && (g.__atelierTempSweep ?? 0) > now - 60_000) return 0;
  g.__atelierTempSweep = now;
  ensureTable();
  const expired = db.select({ id: T.userId }).from(T).where(lt(T.expiresAt, now + 1)).all();
  let n = 0;
  for (const r of expired) if (await removeMember(r.id)) n++;
  return n;
}
