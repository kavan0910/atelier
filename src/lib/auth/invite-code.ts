/**
 * Invite code format. Pure (no DB) so it can be unit-tested. Codes are 8 characters from an alphabet without look-alikes
 * (no 0/O, 1/I/L), shown as "K7QM-4XPA": about 40 bits, plenty for a code that lives a few minutes behind a rate limit.
 */
import { createHash, randomInt } from "node:crypto";

export const INVITE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const INVITE_LENGTH = 8;
/** Lifetimes the owner can pick, in minutes. */
export const INVITE_MINUTES = [5, 10, 15, 30] as const;
export const DEFAULT_INVITE_MINUTES = 10;
/** After a valid code is entered, how long that browser has to finish creating the account. */
export const INVITE_CLAIM_MS = 15 * 60 * 1000;
export const INVITE_CLAIM_COOKIE = "atelier_invite";

export function generateInviteCode(): string {
  let s = "";
  for (let i = 0; i < INVITE_LENGTH; i++) s += INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)];
  return s;
}

/** "k7qm 4xpa", "K7QM-4XPA" → "K7QM4XPA"; null if it can't be a code. Common look-alikes are mapped. */
export function normalizeInviteCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.toUpperCase().replace(/[\s-]+/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  // 0 and 1 aren't in the alphabet: a code containing them was mistyped either way.
  if (s.length !== INVITE_LENGTH || [...s].some((c) => !INVITE_ALPHABET.includes(c))) return null;
  return s;
}

export const formatInviteCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

export const hashInviteCode = (code: string) => createHash("sha256").update(`atelier-invite:${code}`).digest("hex");
