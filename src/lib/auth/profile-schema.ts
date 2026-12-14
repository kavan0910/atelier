/** Zod schemas for profile updates. Pure (shared by API + tests). */
import { z } from "zod";
import { CATEGORY_GROUPS } from "../db/schema";

const cm = (min: number, max: number) => z.number().min(min).max(max).optional();
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const MeasurementsSchema = z
  .object({
    heightCm: cm(90, 250),
    weightKg: cm(25, 300),
    chestCm: cm(50, 200),
    waistCm: cm(40, 200),
    hipsCm: cm(50, 200),
    shoulderCm: cm(25, 80),
    inseamCm: cm(40, 120),
    armCm: cm(35, 100),
    neckCm: cm(25, 60),
    thighCm: cm(30, 100),
  })
  .strict();

export const SettingsPatchSchema = z
  .object({
    homeCity: z.object({ name: z.string().max(200), lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }).nullable(),
    budgets: z.object({ INR: z.number().min(0).max(1e9).optional(), CAD: z.number().min(0).max(1e8).optional() }),
    budgetMode: z.enum(["separate", "converted"]),
    autoCleanAfterDays: z.number().int().min(1).max(60).nullable(),
    lowPowerMode: z.boolean(),
    includeIndianWear: z.boolean(),
    cooldownOverrides: z.partialRecord(z.enum(CATEGORY_GROUPS), z.number().int().min(0).max(365)),
  })
  .partial()
  .strict();

export const ProfilePatchSchema = z
  .object({
    bodyFrame: z.enum(["masculine", "feminine", "neutral"]),
    measurements: MeasurementsSchema,
    skinTone: hex.nullable(),
    hairColor: hex.nullable(),
    hairStyle: z.string().max(40).nullable(),
    onboardingStep: z.number().int().min(0).max(6),
    settings: SettingsPatchSchema,
    resetTaste: z.literal(true),
    /** Rewrite the taste profile from the Holy Drip style guide (built server-side from this profile). */
    applyStyleGuide: z.literal(true),
  })
  .partial()
  .strict();

export type ProfilePatch = z.infer<typeof ProfilePatchSchema>;
