/**
 * Whose API keys serve an AI call. Pure, so the rule is unit-tested (see key-policy.test.ts).
 *
 *   - The server's own keys (.env.local: the owner's) are used ONLY for the owner's account, and NEVER on the public
 *     instance (ATELIER_PUBLIC=1, which is also started with those variables emptied).
 *   - Everyone else, and everyone on the public instance, uses only the keys they saved themselves (Me → AI).
 *   - A call with no known account gets no keys at all (fails closed).
 * A person's own saved key wins over the server's for that provider.
 */
import type { Env } from "./config";

export const KEY_VARS = ["ANTHROPIC_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "FASHN_API_KEY"] as const;
export type KeyProvider = "anthropic" | "gemini" | "fashn";
export const KEY_PROVIDERS: readonly KeyProvider[] = ["anthropic", "gemini", "fashn"];
const VAR_FOR: Record<KeyProvider, (typeof KEY_VARS)[number]> = { anthropic: "ANTHROPIC_API_KEY", gemini: "GEMINI_API_KEY", fashn: "FASHN_API_KEY" };

export const isPublicInstance = (env: Env = process.env) => env.ATELIER_PUBLIC === "1";

/** process env without any API key variables (model names and other settings stay). */
export function withoutKeys(env: Env): Env {
  const out: Env = { ...env };
  for (const k of KEY_VARS) delete out[k];
  return out;
}

export function keyEnvFor(input: { env: Env; userId: string | null; isOwner: boolean; userKeys: Partial<Record<KeyProvider, string>> }): Env {
  const out = withoutKeys(input.env);
  if (input.userId && input.isOwner && !isPublicInstance(input.env)) {
    for (const k of KEY_VARS) if (input.env[k]) out[k] = input.env[k];
  }
  if (input.userId) {
    for (const p of KEY_PROVIDERS) {
      const v = input.userKeys[p];
      if (v) {
        out[VAR_FOR[p]] = v;
        if (p === "gemini") delete out.GOOGLE_API_KEY; // geminiKey() prefers GEMINI_API_KEY anyway; keep it unambiguous
      }
    }
  }
  return out;
}

/** Whether the server's own keys can serve this account here (shown in Me → AI). */
export const serverKeysApply = (env: Env, isOwner: boolean) => isOwner && !isPublicInstance(env);
