import "server-only";
/**
 * Invite-only sign-up. The owner (the first account) makes a one-time code that works for a few minutes and hands it
 * to a friend. The friend enters it on the sign-up page; if it is valid, it is claimed for that browser (a cookie
 * token, hashed here) and they get the account form. Creating the account uses the code up, in the same transaction
 * that creates the user, so one code makes exactly one account.
 *
 *   createInvite(ownerId, minutes)   // → { id, code, expiresAt } (the only time the plain code exists)
 *   claimInvite(code, token?)        // → { ok, claimToken } | { ok: false, reason }
 *   createUserWithInvite(token, …)   // → userId | { error }
 *   listInvites(), revokeInvite(id), listMembers()
 */
import { randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, gt, isNull, ne } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { hashSessionToken } from "./tokens";
import { DEV_USER_ID } from "./constants";
import { INVITE_CODES_DDL } from "./ddl";
import { DEFAULT_INVITE_MINUTES, INVITE_CLAIM_MS, INVITE_MINUTES, generateInviteCode, hashInviteCode, normalizeInviteCode } from "./invite-code";

// Created if missing, so an older data folder works without `npm run db:push` (see ./ddl.ts).
const g = globalThis as unknown as { __atelierInviteDdl?: boolean };
function ensureTable() {
  if (g.__atelierInviteDdl) return;
  (db as unknown as { $client: { exec: (sql: string) => void } }).$client.exec(INVITE_CODES_DDL);
  g.__atelierInviteDdl = true;
}

const T = schema.inviteCodes;

export type InviteStatus = "active" | "claimed" | "used" | "expired" | "revoked";
export type InviteRow = { id: string; hint: string; createdAt: number; expiresAt: number; status: InviteStatus; usedBy: string | null; usedAt: number | null };

function statusOf(r: typeof T.$inferSelect, now: number): InviteStatus {
  if (r.usedAt) return "used";
  if (r.revokedAt) return "revoked";
  if (r.claimHash && (r.claimExpiresAt ?? 0) > now) return "claimed";
  return r.expiresAt > now ? "active" : "expired";
}

export function createInvite(ownerId: string, minutes: number = DEFAULT_INVITE_MINUTES, now = Date.now()) {
  ensureTable();
  const m = (INVITE_MINUTES as readonly number[]).includes(minutes) ? minutes : DEFAULT_INVITE_MINUTES;
  const code = generateInviteCode();
  const row = { id: randomUUID(), codeHash: hashInviteCode(code), hint: code.slice(-2), createdBy: ownerId, createdAt: now, expiresAt: now + m * 60_000 };
  db.insert(T).values(row).run();
  return { id: row.id, code, expiresAt: row.expiresAt };
}

export function listInvites(now = Date.now(), limit = 20): InviteRow[] {
  ensureTable();
  const names = new Map(db.select({ id: schema.users.id, name: schema.users.displayName }).from(schema.users).all().map((u) => [u.id, u.name]));
  return db
    .select()
    .from(T)
    .orderBy(desc(T.createdAt))
    .limit(limit)
    .all()
    .map((r) => ({ id: r.id, hint: r.hint, createdAt: r.createdAt, expiresAt: r.expiresAt, status: statusOf(r, now), usedBy: r.usedBy ? (names.get(r.usedBy) ?? null) : null, usedAt: r.usedAt }));
}

/** Stop a code working (unused codes only). */
export function revokeInvite(id: string, now = Date.now()): boolean {
  ensureTable();
  return db.update(T).set({ revokedAt: now }).where(and(eq(T.id, id), isNull(T.usedAt), isNull(T.revokedAt))).run().changes === 1;
}

export type ClaimResult = { ok: true; claimToken: string; claimExpiresAt: number } | { ok: false; reason: "invalid" | "expired" | "used" | "in_use" };

/**
 * Check a code someone typed. Valid = exists, not used, not revoked, not expired, and not already claimed by another
 * browser. On success it is claimed for this browser (`currentToken` re-claims for the same browser) for
 * INVITE_CLAIM_MS, enough to fill in the form even if the code itself runs out meanwhile.
 */
export function claimInvite(raw: unknown, currentToken: string | null, now = Date.now()): ClaimResult {
  ensureTable();
  const code = normalizeInviteCode(raw);
  if (!code) return { ok: false, reason: "invalid" };
  const r = db.select().from(T).where(eq(T.codeHash, hashInviteCode(code))).get();
  if (!r || r.revokedAt) return { ok: false, reason: "invalid" };
  if (r.usedAt) return { ok: false, reason: "used" };
  const mine = !!currentToken && r.claimHash === hashSessionToken(currentToken);
  const claimLive = !!r.claimHash && (r.claimExpiresAt ?? 0) > now;
  if (claimLive && mine) return { ok: true, claimToken: currentToken!, claimExpiresAt: r.claimExpiresAt! };
  if (claimLive) return { ok: false, reason: "in_use" };
  if (r.expiresAt <= now) return { ok: false, reason: "expired" };
  const token = randomBytes(32).toString("base64url");
  const claimExpiresAt = now + INVITE_CLAIM_MS;
  const n = db
    .update(T)
    .set({ claimHash: hashSessionToken(token), claimExpiresAt })
    .where(and(eq(T.id, r.id), isNull(T.usedAt), isNull(T.revokedAt), gt(T.expiresAt, now)))
    .run().changes;
  return n === 1 ? { ok: true, claimToken: token, claimExpiresAt } : { ok: false, reason: "invalid" };
}

/** Whether this browser holds a live claim (the sign-up form is only shown then). */
export function hasLiveClaim(token: string | null | undefined, now = Date.now()): boolean {
  if (!token) return false;
  ensureTable();
  return !!db.select({ id: T.id }).from(T).where(and(eq(T.claimHash, hashSessionToken(token)), isNull(T.usedAt), isNull(T.revokedAt), gt(T.claimExpiresAt, now))).get();
}

/**
 * Create the account and use the code up, atomically. Fails if the claim is missing, expired, revoked or already used
 * (two tabs racing: only one wins).
 */
export function createUserWithInvite(token: string | null | undefined, input: { email: string; displayName: string; passwordHash: string }, now = Date.now()): { userId: string } | { error: string } {
  if (!token) return { error: "Enter your invite code first." };
  ensureTable();
  const h = hashSessionToken(token);
  const id = randomUUID();
  try {
    return db.transaction((tx) => {
      const used = tx
        .update(T)
        .set({ usedAt: now, claimHash: null })
        .where(and(eq(T.claimHash, h), isNull(T.usedAt), isNull(T.revokedAt), gt(T.claimExpiresAt, now)))
        .returning({ id: T.id })
        .all();
      if (used.length !== 1) throw new InviteGone();
      tx.insert(schema.users).values({ id, email: input.email.trim().toLowerCase(), displayName: input.displayName.trim(), passwordHash: input.passwordHash }).run();
      tx.insert(schema.profiles).values({ userId: id }).onConflictDoNothing().run();
      tx.update(T).set({ usedBy: id }).where(eq(T.id, used[0].id)).run();
      return { userId: id };
    });
  } catch (e) {
    if (e instanceof InviteGone) return { error: "Your invite code has run out or was already used. Ask for a new one." };
    throw e;
  }
}
class InviteGone extends Error {}

/** Everyone with an account, oldest first (the owner first). */
export function listMembers(): { id: string; displayName: string; email: string; createdAt: number; expiresAt: number | null }[] {
  let temps = new Map<string, number>();
  try {
    temps = (db.select().from(schema.tempAccounts).all() as { userId: string; expiresAt: number }[]).reduce((m, r) => m.set(r.userId, r.expiresAt), temps);
  } catch {
    /* table not created yet */
  }
  return db
    .select({ id: schema.users.id, displayName: schema.users.displayName, email: schema.users.email, createdAt: schema.users.createdAt })
    .from(schema.users)
    .where(ne(schema.users.id, DEV_USER_ID))
    .orderBy(schema.users.createdAt)
    .all()
    .map((u) => ({ ...u, expiresAt: temps.get(u.id) ?? null }));
}

/**
 * Remove someone's account and everything that is theirs: the database rows (every user table cascades from `users`,
 * which also signs them out everywhere) and their uploaded photos. The owner can't be removed.
 */
export async function removeMember(userId: string): Promise<boolean> {
  if (!userId || userId === DEV_USER_ID) return false;
  const first = listMembers()[0];
  if (!first || first.id === userId) return false;
  const gone = db.transaction((tx) => {
    tx.delete(schema.aiUsage).where(eq(schema.aiUsage.userId, userId)).run();
    return tx.delete(schema.users).where(eq(schema.users.id, userId)).run().changes === 1;
  });
  if (gone) {
    const { rm } = await import("node:fs/promises");
    const { resolveData } = await import("@/lib/server/paths");
    const { userUploadsRel } = await import("@/lib/wardrobe/storage");
    await rm(resolveData(userUploadsRel(userId)), { recursive: true, force: true }).catch(() => undefined);
  }
  return gone;
}
