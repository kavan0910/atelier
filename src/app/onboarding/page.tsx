import { Suspense } from "react";
import type { Metadata } from "next";
import { requireUser } from "@/lib/server/session";
import { getProfile } from "@/lib/auth/profile";
import { ONBOARDING_STEPS } from "@/lib/auth/onboarding";
import { OnboardingFlow } from "@/components/onboarding/onboarding-flow";
import { toClientProfile } from "@/components/me/types";

export const metadata: Metadata = { title: "Welcome, Atelier" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function OnboardingPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-room" />}>
      <Onboarding searchParams={searchParams} />
    </Suspense>
  );
}

async function Onboarding({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const profile = toClientProfile(getProfile(user.id));
  const raw = (await searchParams).step;
  const requested = Number(Array.isArray(raw) ? raw[0] : raw);
  // ?step=N resumes anywhere; otherwise continue after the last completed step.
  const step = Number.isInteger(requested) && requested >= 1 && requested <= ONBOARDING_STEPS
    ? requested
    : Math.min(profile.onboardingStep + 1, ONBOARDING_STEPS);
  return <OnboardingFlow key={step} initialStep={step} profile={profile} name={user.displayName.split(" ")[0] ?? ""} />;
}
