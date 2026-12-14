import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";

export const ONBOARDING_STEPS = 6;

/** True while the user hasn't finished (or skipped through) first-run onboarding. */
export function needsOnboarding(userId: string): boolean {
  const p = db
    .select({ step: schema.profiles.onboardingStep })
    .from(schema.profiles)
    .where(eq(schema.profiles.userId, userId))
    .get();
  return (p?.step ?? 0) < ONBOARDING_STEPS;
}

/** Where to send a user right after sign-in. */
export function postLoginRedirect(userId: string, next: string): string {
  return needsOnboarding(userId) ? "/onboarding" : next;
}
