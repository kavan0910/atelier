import { NextResponse } from "next/server";
import { jsonError } from "@/lib/auth/http";
import { clientIp, sameOrigin } from "@/lib/auth/request";
import { loginLimiter } from "@/lib/auth/rate-limit";
import { authenticationOptions } from "@/lib/auth/webauthn";

export async function POST() {
  if (!(await sameOrigin())) return jsonError(403, "Cross-origin request refused");
  const r = loginLimiter.check(`ip:${await clientIp()}`);
  if (!r.ok) return jsonError(429, "Too many attempts. Try again in a few minutes.", { retryAfterMs: r.retryAfterMs });
  return NextResponse.json(await authenticationOptions());
}
