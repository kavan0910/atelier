import "server-only";
import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { CHALLENGE_COOKIE, CHALLENGE_TTL_MS } from "./constants";
import { isSecureRequest } from "./request";

/** Server-side, short-lived WebAuthn challenges. The browser only holds an opaque handle. */
type Entry = { challenge: string; purpose: "register" | "login"; userId?: string; expiresAt: number };
const g = globalThis as unknown as { __atelierChallenges?: Map<string, Entry> };
const store = (g.__atelierChallenges ??= new Map());

function sweep(now = Date.now()) {
  for (const [k, v] of store) if (v.expiresAt <= now) store.delete(k);
}

export async function saveChallenge(entry: Omit<Entry, "expiresAt">): Promise<void> {
  sweep();
  const handle = randomBytes(24).toString("base64url");
  store.set(handle, { ...entry, expiresAt: Date.now() + CHALLENGE_TTL_MS });
  (await cookies()).set(CHALLENGE_COOKIE, handle, {
    httpOnly: true,
    sameSite: "strict",
    secure: await isSecureRequest(),
    path: "/api/auth",
    maxAge: CHALLENGE_TTL_MS / 1000,
  });
}

/** One-shot: returns and deletes the pending challenge for this browser. */
export async function consumeChallenge(purpose: Entry["purpose"]): Promise<Entry | null> {
  const jar = await cookies();
  const handle = jar.get(CHALLENGE_COOKIE)?.value;
  if (!handle) return null;
  jar.delete({ name: CHALLENGE_COOKIE, path: "/api/auth" });
  const e = store.get(handle);
  store.delete(handle);
  if (!e || e.purpose !== purpose || e.expiresAt <= Date.now()) return null;
  return e;
}
