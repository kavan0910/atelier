import { NextResponse } from "next/server";
import { getUser } from "@/lib/server/session";
import { needsOnboarding } from "@/lib/auth/onboarding";
import { markOnboardingChecked } from "@/lib/auth/http";
import { safeNext } from "@/lib/auth/constants";

/**
 * Hit once per browser by the proxy on the first visit to /today: a fresh user (onboarding
 * incomplete) is sent to /onboarding, everyone else continues. The cookie makes it one-time.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const next = safeNext(url.searchParams.get("next"));
  const user = await getUser();
  if (!user) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(next)}`, req.url), 303);
  await markOnboardingChecked();
  const dest = needsOnboarding(user.id) ? "/onboarding" : next;
  return NextResponse.redirect(new URL(dest, req.url), 303);
}
