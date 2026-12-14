import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { hashPassword, MIN_PASSWORD_LENGTH } from "@/lib/auth/password";
import { createUser, findUserByEmail, signupMode } from "@/lib/auth/users";
import { createSession } from "@/lib/auth/sessions";
import { jsonError, markOnboardingChecked, readJson } from "@/lib/auth/http";
import { clientIp } from "@/lib/auth/request";
import { loginLimiter } from "@/lib/auth/rate-limit";
import { createUserWithInvite, hasLiveClaim } from "@/lib/auth/invites";
import { INVITE_CLAIM_COOKIE } from "@/lib/auth/invite-code";

const Body = z.object({
  email: z.email().max(254),
  displayName: z.string().trim().min(1).max(80),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(512),
});

/**
 * Create an account. On first run anyone can (that account owns Atelier); after that only a browser holding a valid,
 * claimed invite code (see /api/auth/invite), and the code is used up by the account it creates.
 */
export async function POST(req: Request) {
  const parsed = await readJson(req);
  if ("response" in parsed) return parsed.response;
  const mode = signupMode();
  if (mode === "closed") return jsonError(403, "Sign-up is closed. Sign in instead.");
  const jar = await cookies();
  const claim = jar.get(INVITE_CLAIM_COOKIE)?.value ?? null;
  if (mode === "invite" && !hasLiveClaim(claim)) return jsonError(403, "Sign-up needs an invite code. Enter the code you were given first.", { needsInvite: true });

  const ipKey = `signup:${await clientIp()}`;
  const limit = loginLimiter.check(ipKey);
  if (!limit.ok) return jsonError(429, "Too many attempts. Try again later.", { retryAfterMs: limit.retryAfterMs });
  loginLimiter.hit(ipKey);

  const body = Body.safeParse(parsed.body);
  if (!body.success) return jsonError(400, "Check your name, email and a password of at least 8 characters.");
  const { email, displayName, password } = body.data;
  if (findUserByEmail(email)) return jsonError(409, "An account with this email already exists.");

  let userId: string;
  if (mode === "invite") {
    const r = createUserWithInvite(claim, { email, displayName, passwordHash: await hashPassword(password) });
    if ("error" in r) return jsonError(403, r.error, { needsInvite: true });
    userId = r.userId;
    jar.delete(INVITE_CLAIM_COOKIE);
  } else {
    userId = createUser({ email, displayName, passwordHash: await hashPassword(password) });
  }
  await createSession(userId);
  await markOnboardingChecked();
  return NextResponse.json({ ok: true, redirect: "/onboarding" });
}
