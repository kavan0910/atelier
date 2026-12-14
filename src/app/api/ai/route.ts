import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/server/session";
import { getProfile, updateProfile } from "@/lib/auth/profile";
import { jsonError, readJson } from "@/lib/auth/http";
import { aiStatus, withAiUser } from "@/lib/ai/provider";
import { isPublicInstance, serverKeysApply } from "@/lib/ai/key-policy";
import { userKeyHints } from "@/lib/ai/user-keys";
import { isOwner } from "@/lib/auth/users";
import { anthropicModel, geminiImageModel, geminiModel, geminiPortraitAngleModel, geminiPortraitModel } from "@/lib/ai/config";
import type { AiSettingsDTO } from "@/lib/ai/settings-dto";
import { monthlyUsage } from "@/lib/ai/usage-store";
import { portraitQualityOptions } from "@/lib/portrait/costs";
import { portraitQuality } from "@/lib/portrait/plan";
import type { Settings } from "@/lib/db/schema";

const PatchSchema = z
  .object({
    aiProvider: z.enum(["auto", "anthropic", "gemini"]).optional(),
    tryOnProvider: z.enum(["auto", "gemini", "fashn"]).optional(),
    portraitQuality: z.enum(["economy", "best"]).optional(),
    portraitRenders: z.boolean().optional(),
  })
  .strict();

function dto(userId: string, settings: Settings): AiSettingsDTO {
  const preference = {
    aiProvider: settings.aiProvider ?? "auto",
    tryOnProvider: settings.tryOnProvider ?? "auto",
    portraitQuality: portraitQuality(settings.portraitQuality, process.env),
    portraitRenders: settings.portraitRenders === true,
  } as const;
  return {
    // Status for THIS account's keys (its own saved keys, plus the server's only where key-policy allows).
    status: withAiUser(userId, () => aiStatus({ text: preference.aiProvider, image: preference.tryOnProvider })),
    keys: {
      saved: userKeyHints(userId),
      serverKeys: serverKeysApply(process.env, isOwner(userId)),
      publicSite: isPublicInstance(),
    },
    preference,
    models: {
      anthropic: { reasoning: anthropicModel("stylist"), fast: anthropicModel("tagger") },
      gemini: { reasoning: geminiModel("stylist"), fast: geminiModel("tagger"), image: geminiImageModel(), portrait: geminiPortraitModel(), portraitAngle: geminiPortraitAngleModel() },
    },
    portrait: { options: portraitQualityOptions(process.env) },
    usage: monthlyUsage(userId),
  };
}

/** Which AI providers are configured (never the keys) and the user's preferences. */
export async function GET() {
  const user = await requireUser();
  return NextResponse.json(dto(user.id, getProfile(user.id).settings));
}

/** Save `settings.aiProvider` / `settings.tryOnProvider` / `settings.portraitQuality` / `settings.portraitRenders`, merged into the existing settings. */
export async function PATCH(req: Request) {
  const parsed = await readJson(req);
  if ("response" in parsed) return parsed.response;
  const user = await requireUser();
  const body = PatchSchema.safeParse(parsed.body);
  if (!body.success) return jsonError(400, "Invalid AI settings", { issues: body.error.issues });
  const current = getProfile(user.id);
  const settings: Settings = { ...current.settings, ...body.data };
  return NextResponse.json(dto(user.id, updateProfile(user.id, { settings }).settings));
}
