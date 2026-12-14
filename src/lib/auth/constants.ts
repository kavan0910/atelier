/**
 * Auth constants & env-derived config. Pure: safe to import from proxy, route handlers and tests
 * (no `server-only`, no DB).
 */
export const SESSION_COOKIE = "atelier_session";
/** Short-lived cookie pointing at a server-side WebAuthn challenge. */
export const CHALLENGE_COOKIE = "atelier_wa";
/** Set once the "fresh user → onboarding" check has run in this browser. */
export const ONBOARDING_CHECKED_COOKIE = "atelier_onb";

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days, sliding
/** Only push the DB expiry forward when it has moved by at least this much (limits writes). */
export const SESSION_REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export const DEV_USER_ID = "dev-user";

export function devAutologinEnabled(): boolean {
  return process.env.ATELIER_DEV_AUTOLOGIN === "1";
}

/**
 * Sign-up is open while no owner exists. Set ATELIER_ALLOW_SIGNUP=1 to keep it open afterwards
 * (multi-user / product mode), or ATELIER_ALLOW_SIGNUP=0 to close it even on first run.
 */
export function signupPolicy(): "first-run" | "open" | "closed" {
  const v = process.env.ATELIER_ALLOW_SIGNUP;
  if (v === "1" || v === "true") return "open";
  if (v === "0" || v === "false") return "closed";
  return "first-run";
}

function list(v: string | undefined, fallback: string): string[] {
  return (v ?? fallback)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** RP_ID may list several hostnames (e.g. "localhost,atelier.tailnet-xyz.ts.net"). */
export function rpIds(): string[] {
  return list(process.env.RP_ID, "localhost");
}
/** ORIGIN may list several origins (e.g. "http://localhost:3000,https://atelier.tailnet-xyz.ts.net"). */
export function expectedOrigins(): string[] {
  return list(process.env.ORIGIN, "http://localhost:3000").map((o) => o.replace(/\/$/, ""));
}

/** Pick the RP ID matching the request host (so localhost and a Tailscale hostname both work). */
export function rpIdForHost(host: string | null | undefined): string {
  const ids = rpIds();
  const hostname = (host ?? "").split(":")[0].toLowerCase();
  return ids.find((id) => hostname === id || hostname.endsWith("." + id)) ?? ids[0];
}

export const RP_NAME = "Atelier";

/** Only allow same-site relative redirects ("/today", not "//evil.com" or "https://…"). */
export function safeNext(next: string | null | undefined, fallback = "/today"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  if (next.startsWith("/login") || next.startsWith("/api/")) return fallback;
  return next;
}
