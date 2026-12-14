import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { jsonError, readJson } from "@/lib/auth/http";
import { clientIp, isSecureRequest } from "@/lib/auth/request";
import { RateLimiter } from "@/lib/auth/rate-limit";
import { claimInvite } from "@/lib/auth/invites";
import { INVITE_CLAIM_COOKIE } from "@/lib/auth/invite-code";
import { signupMode } from "@/lib/auth/users";

const g = globalThis as unknown as { __atelierInviteLimiter?: RateLimiter };
/** 10 wrong codes per 15 minutes per address. */
const limiter = (g.__atelierInviteLimiter ??= new RateLimiter(10, 15 * 60 * 1000));

const Body = z.object({ code: z.string().max(40) });

const MESSAGES = {
  invalid: "That code isn't valid. Check it, or ask for a new one.",
  expired: "That code has run out. Ask for a new one.",
  used: "That code has already been used. Ask for a new one.",
  in_use: "That code is already being used on another device.",
} as const;

/** Step one of sign-up: check an invite code. If valid, this browser may create one account for the next 15 minutes. */
export async function POST(req: Request) {
  const parsed = await readJson(req);
  if ("response" in parsed) return parsed.response;
  if (signupMode() === "closed") return jsonError(403, "Sign-up is closed. Sign in instead.");
  const key = `invite:${await clientIp()}`;
  const limit = limiter.check(key);
  if (!limit.ok) return jsonError(429, "Too many wrong codes. Try again later.", { retryAfterMs: limit.retryAfterMs });
  const body = Body.safeParse(parsed.body);
  if (!body.success) {
    limiter.hit(key);
    return jsonError(400, MESSAGES.invalid);
  }
  const jar = await cookies();
  const r = claimInvite(body.data.code, jar.get(INVITE_CLAIM_COOKIE)?.value ?? null);
  if (!r.ok) {
    limiter.hit(key);
    return jsonError(400, MESSAGES[r.reason], { reason: r.reason });
  }
  jar.set(INVITE_CLAIM_COOKIE, r.claimToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: await isSecureRequest(),
    path: "/",
    expires: new Date(r.claimExpiresAt),
  });
  return NextResponse.json({ ok: true, claimExpiresAt: r.claimExpiresAt });
}
