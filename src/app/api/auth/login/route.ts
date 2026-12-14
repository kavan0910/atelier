import { NextResponse } from "next/server";
import { z } from "zod";
import { fakeVerify, verifyPassword } from "@/lib/auth/password";
import { findUserByEmail } from "@/lib/auth/users";
import { createSession } from "@/lib/auth/sessions";
import { jsonError, markOnboardingChecked, readJson } from "@/lib/auth/http";
import { clientIp } from "@/lib/auth/request";
import { loginLimiter } from "@/lib/auth/rate-limit";
import { postLoginRedirect } from "@/lib/auth/onboarding";
import { safeNext } from "@/lib/auth/constants";
import { isExpiredTemp, sweepExpiredTemps } from "@/lib/auth/temp-accounts";

const Body = z.object({
  email: z.string().trim().max(254),
  password: z.string().max(512),
  next: z.string().max(512).optional(),
});

export async function POST(req: Request) {
  const parsed = await readJson(req);
  if ("response" in parsed) return parsed.response;
  const body = Body.safeParse(parsed.body);
  if (!body.success) return jsonError(400, "Enter your email and password.");
  const { email, password, next } = body.data;

  const keys = [`ip:${await clientIp()}`, `acct:${email.toLowerCase()}`];
  for (const k of keys) {
    const r = loginLimiter.check(k);
    if (!r.ok) return jsonError(429, "Too many attempts. Try again in a few minutes.", { retryAfterMs: r.retryAfterMs });
  }

  await sweepExpiredTemps().catch(() => undefined);
  const found = findUserByEmail(email);
  const user = found && isExpiredTemp(found.id) ? undefined : found; // an expired temporary login is gone
  const ok = user?.passwordHash ? await verifyPassword(password, user.passwordHash) : await fakeVerify(password);
  if (!user || !ok) {
    keys.forEach((k) => loginLimiter.hit(k));
    return jsonError(401, "That email and password don't match.");
  }
  keys.forEach((k) => loginLimiter.reset(k));
  await createSession(user.id);
  const redirect = postLoginRedirect(user.id, safeNext(next));
  if (redirect === "/onboarding") await markOnboardingChecked();
  return NextResponse.json({ ok: true, redirect });
}
