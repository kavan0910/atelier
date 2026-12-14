/**
 * Password hashing with Node's scrypt. Stored format: "scrypt$N$r$p$saltB64url$hashB64url".
 * Legacy "salt:hash" (hex) is also accepted for verification (schema comment format).
 */
import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

const KEYLEN = 64;
const PARAMS = { N: 16384, r: 8, p: 1 } as const;
export const MIN_PASSWORD_LENGTH = 8;

function scrypt(password: string, salt: Buffer, keylen: number, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCb(password.normalize("NFKC"), salt, keylen, { ...opts, maxmem: 64 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
}

export async function hashPassword(password: string): Promise<string> {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, KEYLEN, PARAMS);
  return ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, salt.toString("base64url"), key.toString("base64url")].join("$");
}

/** Constant-time verification. Returns false for malformed hashes instead of throwing. */
export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored || typeof password !== "string") return false;
  try {
    let salt: Buffer, expected: Buffer, opts: ScryptOptions;
    if (stored.startsWith("scrypt$")) {
      const [, n, r, p, s, h] = stored.split("$");
      salt = Buffer.from(s, "base64url");
      expected = Buffer.from(h, "base64url");
      opts = { N: Number(n), r: Number(r), p: Number(p) };
    } else if (stored.includes(":")) {
      const [s, h] = stored.split(":");
      salt = Buffer.from(s, "hex");
      expected = Buffer.from(h, "hex");
      opts = PARAMS;
    } else return false;
    if (!expected.length || !salt.length) return false;
    const actual = await scrypt(password, salt, expected.length, opts);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** Burn comparable time when the user doesn't exist, to avoid a user-enumeration timing oracle. */
let dummy: Promise<string> | null = null;
export async function fakeVerify(password: string): Promise<false> {
  dummy ??= hashPassword("not-a-real-password");
  await verifyPassword(password, await dummy);
  return false;
}
