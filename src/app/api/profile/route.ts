import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/session";
import { getProfile, updateProfile, type Profile } from "@/lib/auth/profile";
import { ProfilePatchSchema } from "@/lib/auth/profile-schema";
import { jsonError, readJson } from "@/lib/auth/http";
import type { Settings } from "@/lib/db/schema";
import { styleGuide, tasteFromGuide } from "@/lib/style/holydrip";

export async function GET() {
  const user = await requireUser();
  return NextResponse.json({ profile: getProfile(user.id) });
}

export async function PATCH(req: Request) {
  const parsed = await readJson(req);
  if ("response" in parsed) return parsed.response;
  const user = await requireUser();
  const body = ProfilePatchSchema.safeParse(parsed.body);
  if (!body.success) return jsonError(400, "Invalid profile update", { issues: body.error.issues });
  const { settings, resetTaste, applyStyleGuide, onboardingStep, ...rest } = body.data;
  const current = getProfile(user.id);
  const patch: Partial<Omit<Profile, "userId">> = { ...rest };
  if (settings) {
    const merged: Settings = { ...current.settings };
    for (const [k, v] of Object.entries(settings)) {
      if (k === "homeCity" && v === null) delete merged.homeCity;
      else (merged as Record<string, unknown>)[k] = v;
    }
    patch.settings = merged;
  }
  if (resetTaste) {
    patch.tasteProfile = "";
    patch.styleQuiz = [];
  }
  if (applyStyleGuide) {
    // Built from the profile as it will be after this patch; keeps the quiz's "Likes …" sentence if there is one.
    const after = { ...current, ...patch };
    const likes = /\b(Likes|Liked:)[^.]*\./.exec(current.tasteProfile ?? "")?.[0] ?? "";
    patch.tasteProfile = `${tasteFromGuide(styleGuide(after))} ${likes}`.trim().slice(0, 1200);
  }
  // Progress only moves forward, except an explicit restart (0).
  if (onboardingStep !== undefined) {
    patch.onboardingStep = onboardingStep === 0 ? 0 : Math.max(current.onboardingStep, onboardingStep);
  }
  return NextResponse.json({ profile: updateProfile(user.id, patch) });
}
