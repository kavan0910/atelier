import { NextResponse, type NextRequest } from "next/server";
import {
  ONBOARDING_CHECKED_COOKIE,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  devAutologinEnabled,
} from "@/lib/auth/constants";
import { looksLikeToken } from "@/lib/auth/tokens";

/**
 * Optimistic auth check (cookie presence/shape only — the real check is requireUser() against the
 * DB). Unauthenticated page requests go to /login. Also:
 *  - slides the session cookie's 30-day lifetime,
 *  - sends the first /today visit in a browser through /api/auth/onboarding-gate, which redirects a
 *    fresh user to /onboarding exactly once.
 */
export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const hasSession = looksLikeToken(token);

  if (!hasSession && !devAutologinEnabled()) {
    const url = new URL("/login", req.url);
    if (pathname !== "/") url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }

  if (pathname === "/today" && !req.cookies.has(ONBOARDING_CHECKED_COOKIE)) {
    const url = new URL("/api/auth/onboarding-gate", req.url);
    url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }

  const res = NextResponse.next();
  if (hasSession) {
    const secure =
      req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto")?.split(",")[0].trim() === "https";
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure,
      path: "/",
      maxAge: SESSION_TTL_MS / 1000,
    });
  }
  return res;
}

export const config = {
  matcher: [
    // Pages only: skip API routes, Next internals, static assets, the login page, PWA files and demo media.
    "/((?!api/|_next/static|_next/image|login|manifest|icons/|demo|favicon\\.ico|sw\\.js|robots\\.txt|.*\\.[a-zA-Z0-9]+$).*)",
  ],
};
