/**
 * Encryption for the API keys people save in Me → AI. Pure (a secret is passed in) so it can be unit-tested.
 * AES-256-GCM with a fresh 12-byte IV per key; the stored form is "v1.<iv>.<tag>.<ciphertext>" (base64url).
 * The AES key is derived from the app secret with HKDF, so the raw secret is never used directly.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const INFO = "atelier user api keys v1";

function aesKey(secret: string): Buffer {
  if (!secret || secret.length < 16) throw new Error("Key encryption secret is missing or too short.");
  return Buffer.from(hkdfSync("sha256", secret, "atelier", INFO, 32));
}

export function encryptApiKey(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", aesKey(secret), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

/** null if the blob is malformed, was made with another secret, or was tampered with. */
export function decryptApiKey(blob: string, secret: string): string | null {
  const [v, iv, tag, ct] = blob.split(".");
  if (v !== "v1" || !iv || !tag || !ct) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", aesKey(secret), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** What the person sees for a saved key: "…" + last 4 characters. */
export const apiKeyHint = (key: string) => `…${key.trim().slice(-4)}`;

/** Light sanity check on a pasted key: no spaces, a plausible length. The provider is the real judge. */
export function validApiKey(key: unknown): key is string {
  return typeof key === "string" && /^[A-Za-z0-9._\-~+/=:]{20,300}$/.test(key.trim());
}
