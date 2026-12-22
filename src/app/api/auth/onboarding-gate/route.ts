import { NextResponse } from "next/server";
import { getUser } from "@/lib/server/session";
import { needsOnboarding } from "@/lib/auth/onboarding";
import { markOnboardingChecked } from "@/lib/auth/http";
import { safeNext } from "@/lib/auth/constants";

/**
 * Hit once per browser by the proxy on the first visit to /today: a fresh user (onboarding
 * incomplete) is sent to /onboarding, everyone else continues. The cookie makes it one-time.
 */
/**
 * Same-origin redirect with a relative Location. Route handlers see req.url with the bind host (`localhost`), not the
 * host the browser used (e.g. 127.0.0.1 or a tailnet name); an absolute URL built from it sends the browser to another
 * host, where its session cookie doesn't exist.
 */
function seeOther(path: string) {
  return new NextResponse(null, { status: 303, headers: { Location: path } });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const next = safeNext(url.searchParams.get("next"));
  const user = await getUser();
  if (!user) return seeOther(`/login?next=${encodeURIComponent(next)}`);
  await markOnboardingChecked();
  const dest = needsOnboarding(user.id) ? "/onboarding" : next;
  return seeOther(dest);
}
