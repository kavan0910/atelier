import type { BodyFrame, Measurements, Settings } from "@/lib/db/schema";

/** The slice of `profiles` the client screens work with (JSON-serialisable). */
export type ClientProfile = {
  bodyFrame: BodyFrame;
  measurements: Measurements;
  skinTone: string | null;
  hairColor: string | null;
  hairStyle: string | null;
  bodyPhotos: { front?: string; side?: string; back?: string };
  facePhotos: string[];
  tasteProfile: string;
  styleQuiz: { lookId: string; liked: boolean }[];
  onboardingStep: number;
  settings: Settings;
};

export type AppearanceState = Pick<ClientProfile, "bodyFrame" | "measurements" | "skinTone" | "hairColor" | "hairStyle">;

export type PasskeyInfo = { id: string; createdAt: number; transports: string[] | null };

export function toClientProfile(p: ClientProfile): ClientProfile {
  return {
    bodyFrame: p.bodyFrame,
    measurements: p.measurements ?? {},
    skinTone: p.skinTone,
    hairColor: p.hairColor,
    hairStyle: p.hairStyle,
    bodyPhotos: p.bodyPhotos ?? {},
    facePhotos: p.facePhotos ?? [],
    tasteProfile: p.tasteProfile ?? "",
    styleQuiz: p.styleQuiz ?? [],
    onboardingStep: p.onboardingStep ?? 0,
    settings: p.settings ?? {},
  };
}

export const fileUrl = (rel: string) => `/api/files/${rel.split("/").map(encodeURIComponent).join("/")}`;
