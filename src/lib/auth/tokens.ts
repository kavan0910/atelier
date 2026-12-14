/** Session token helpers. Pure (no DB) so they can be unit-tested. */
import { createHash, randomBytes } from "node:crypto";
import { SESSION_REFRESH_INTERVAL_MS, SESSION_TTL_MS } from "./constants";

/** 256-bit random token, base64url. Only ever sent to the browser; never stored. */
export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

/** What we store in `sessions.id`. */
export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Cheap shape check for the proxy's optimistic test. */
export function looksLikeToken(v: string | undefined | null): v is string {
  return !!v && /^[A-Za-z0-9_-]{43}$/.test(v);
}

export function sessionExpiry(now = Date.now()): number {
  return now + SESSION_TTL_MS;
}

export function isSessionExpired(expiresAt: number, now = Date.now()): boolean {
  return expiresAt <= now;
}

/** Sliding expiry: refresh when at least a day of the 30-day window has been used. */
export function shouldRefreshSession(expiresAt: number, now = Date.now()): boolean {
  return !isSessionExpired(expiresAt, now) && sessionExpiry(now) - expiresAt >= SESSION_REFRESH_INTERVAL_MS;
}
