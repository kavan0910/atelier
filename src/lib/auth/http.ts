import "server-only";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { ONBOARDING_CHECKED_COOKIE } from "./constants";
import { isSecureRequest, sameOrigin } from "./request";

export function jsonError(status: number, error: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ error, ...extra }, { status });
}

/** Parse a JSON body and reject cross-origin posts. Returns a Response on failure. */
export async function readJson(req: Request): Promise<{ body: unknown } | { response: NextResponse }> {
  if (!(await sameOrigin())) return { response: jsonError(403, "Cross-origin request refused") };
  try {
    return { body: await req.json() };
  } catch {
    return { response: jsonError(400, "Invalid JSON") };
  }
}

/** Mark that the once-per-browser onboarding check has happened. */
export async function markOnboardingChecked() {
  (await cookies()).set(ONBOARDING_CHECKED_COOKIE, "1", {
    httpOnly: true,
    sameSite: "lax",
    secure: await isSecureRequest(),
    path: "/",
    maxAge: 365 * 24 * 60 * 60,
  });
}
