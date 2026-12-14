import { z } from "zod";
import { body, json, route } from "@/lib/stylist/http";
import { getProfile, updateProfile } from "@/lib/auth/profile";

const MorningSchema = z.object({
  morningPush: z
    .object({
      time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "time must be HH:MM"),
      timezone: z.string().min(1).max(64).refine((tz) => {
        try {
          new Intl.DateTimeFormat("en", { timeZone: tz });
          return true;
        } catch {
          return false;
        }
      }, "unknown timezone"),
    })
    .nullable(),
});

/** PUT /api/push/morning { morningPush: { time: "07:30", timezone: "Asia/Kolkata" } | null } */
export const PUT = route(async (req, user) => {
  const { morningPush } = await body(req, MorningSchema);
  const current = getProfile(user.id);
  const profile = updateProfile(user.id, { settings: { ...current.settings, morningPush } });
  return json({ morningPush: profile.settings.morningPush ?? null });
});
