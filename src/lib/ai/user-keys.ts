import "server-only";
/**
 * People's own AI keys (Me → AI), encrypted at rest. Plain keys exist only in memory while a call is made; the API
 * never returns them, only a hint ("…abcd").
 *
 *   setUserKey(userId, "gemini", key) · removeUserKey(userId, "gemini") · userKeyHints(userId) · userKeys(userId)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { DATA_DIR } from "@/lib/server/paths";
import { USER_API_KEYS_DDL } from "@/lib/auth/ddl";
import { apiKeyHint, decryptApiKey, encryptApiKey } from "./key-crypto";
import { KEY_PROVIDERS, type KeyProvider } from "./key-policy";

const T = schema.userApiKeys;
const g = globalThis as unknown as { __atelierUserKeysDdl?: boolean; __atelierKeySecret?: string };

function ensureTable() {
  if (g.__atelierUserKeysDdl) return;
  (db as unknown as { $client: { exec: (sql: string) => void } }).$client.exec(USER_API_KEYS_DDL);
  g.__atelierUserKeysDdl = true;
}

/** AUTH_SECRET when set; otherwise a random secret kept in the data folder (created once, owner-only file). */
function secret(): string {
  if (g.__atelierKeySecret) return g.__atelierKeySecret;
  const env = process.env.AUTH_SECRET?.trim();
  if (env && env.length >= 16) return (g.__atelierKeySecret = env);
  const file = path.join(DATA_DIR, ".api-key-secret");
  if (!existsSync(file)) {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(file, randomBytes(32).toString("base64url"), { mode: 0o600, flag: "wx" });
  }
  return (g.__atelierKeySecret = readFileSync(file, "utf8").trim());
}

export function setUserKey(userId: string, provider: KeyProvider, key: string, now = Date.now()): string {
  ensureTable();
  const plain = key.trim();
  const row = { userId, provider, secret: encryptApiKey(plain, secret()), hint: apiKeyHint(plain), updatedAt: now };
  db.insert(T)
    .values(row)
    .onConflictDoUpdate({ target: [T.userId, T.provider], set: { secret: row.secret, hint: row.hint, updatedAt: now } })
    .run();
  return row.hint;
}

export function removeUserKey(userId: string, provider: KeyProvider): boolean {
  ensureTable();
  return db.delete(T).where(and(eq(T.userId, userId), eq(T.provider, provider))).run().changes > 0;
}

export function userKeyHints(userId: string): Record<KeyProvider, string | null> {
  ensureTable();
  const out = Object.fromEntries(KEY_PROVIDERS.map((p) => [p, null])) as Record<KeyProvider, string | null>;
  for (const r of db.select({ provider: T.provider, hint: T.hint }).from(T).where(eq(T.userId, userId)).all()) out[r.provider] = r.hint;
  return out;
}

/** Decrypted keys for one account (in memory only). A key that can't be decrypted is skipped. */
export function userKeys(userId: string): Partial<Record<KeyProvider, string>> {
  ensureTable();
  const out: Partial<Record<KeyProvider, string>> = {};
  for (const r of db.select().from(T).where(eq(T.userId, userId)).all()) {
    const plain = decryptApiKey(r.secret, secret());
    if (plain) out[r.provider] = plain;
  }
  return out;
}
