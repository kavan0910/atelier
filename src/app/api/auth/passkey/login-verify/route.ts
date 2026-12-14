import { NextResponse } from "next/server";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import { jsonError, markOnboardingChecked, readJson } from "@/lib/auth/http";
import { clientIp } from "@/lib/auth/request";
import { loginLimiter } from "@/lib/auth/rate-limit";
import { verifyAuthentication } from "@/lib/auth/webauthn";
import { createSession } from "@/lib/auth/sessions";
import { postLoginRedirect } from "@/lib/auth/onboarding";
import { safeNext } from "@/lib/auth/constants";

export async function POST(req: Request) {
  const parsed = await readJson(req);
  if ("response" in parsed) return parsed.response;
  const ipKey = `ip:${await clientIp()}`;
  const r = loginLimiter.check(ipKey);
  if (!r.ok) return jsonError(429, "Too many attempts. Try again in a few minutes.", { retryAfterMs: r.retryAfterMs });

  const { response, next } = (parsed.body ?? {}) as { response?: AuthenticationResponseJSON; next?: string };
  let userId: string | null = null;
  try {
    userId = response ? await verifyAuthentication(response) : null;
  } catch {
    userId = null;
  }
  if (!userId) {
    loginLimiter.hit(ipKey);
    return jsonError(401, "That passkey wasn't recognised.");
  }
  loginLimiter.reset(ipKey);
  await createSession(userId);
  const redirect = postLoginRedirect(userId, safeNext(next));
  if (redirect === "/onboarding") await markOnboardingChecked();
  return NextResponse.json({ ok: true, redirect });
}
