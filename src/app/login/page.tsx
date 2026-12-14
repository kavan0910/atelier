import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/sessions";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { signupMode, ownerCount } from "@/lib/auth/users";
import { hasLiveClaim } from "@/lib/auth/invites";
import { INVITE_CLAIM_COOKIE, formatInviteCode, normalizeInviteCode } from "@/lib/auth/invite-code";
import { safeNext } from "@/lib/auth/constants";
import { HudLabel, Stage } from "@/components/studio";
import { HangerGlyph } from "@/components/studio/hanger-rail";
import { LoginClient } from "./login-client";

export const metadata: Metadata = { title: "Sign in, Atelier" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Sign in: a studio cover. The empty studio (sweep, crop corners, one hanger on the floor line) carries the heavy
 * wordmark; the form stands beside it on desktop and under it on phones. No marketing copy.
 */
export default function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className="grid min-h-dvh bg-canvas md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <Stage
        flush
        floor={false}
        className="h-[40dvh] min-h-[260px] md:h-auto md:min-h-dvh"
        label={<HudLabel>Wardrobe and stylist</HudLabel>}
      >
        {/* One empty hanger on a hairline rod: the studio before anything is on the rail. */}
        <div aria-hidden className="absolute inset-x-0 top-[22%]">
          <span className="block h-px w-full bg-line-strong" />
          <HangerGlyph className="absolute top-0 left-[64%] h-[40px] w-[106px] -translate-x-1/2 -translate-y-[6px] text-ink-3 md:h-[56px] md:w-[150px] md:-translate-y-[8px]" />
        </div>
        <p className="display absolute bottom-4 left-4 text-[clamp(4rem,22vw,11.5rem)] leading-[0.82] tracking-[-0.03em] text-ink md:bottom-6 md:left-6">
          Atelier
        </p>
      </Stage>

      <div className="flex flex-col justify-center px-4 pt-8 pb-[max(2.5rem,env(safe-area-inset-bottom))] md:px-12 lg:px-16">
        <div className="w-full max-w-[400px]">
          <Suspense fallback={<div className="h-96" />}>
            <Gate searchParams={searchParams} />
          </Suspense>
        </div>
      </div>
    </main>
  );
}

async function Gate({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : null);
  if (await getSessionUser()) redirect(next);
  const firstRun = ownerCount() === 0;
  await connection(); // invite claims are checked against the clock: render per request
  const signup = signupMode();
  // An invite link (/login?code=K7QM-4XPA) fills the code in; a browser that already checked a code goes straight on.
  const code = normalizeInviteCode(sp.code);
  const wantsSignup = sp.mode === "signup" || !!code;
  const claimed = signup === "invite" && hasLiveClaim((await cookies()).get(INVITE_CLAIM_COOKIE)?.value);
  const mode =
    signup === "open" && (firstRun || wantsSignup) ? "signup" : signup === "invite" && wantsSignup ? (claimed && !code ? "signup" : "invite") : "signin";
  return <LoginClient mode={mode} firstRun={firstRun} signup={signup} initialCode={code ? formatInviteCode(code) : ""} next={next} />;
}
