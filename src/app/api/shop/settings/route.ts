import { z } from "zod";
import { handler, readJson } from "@/lib/wardrobe/http";
import { getProfile, updateProfile } from "@/lib/auth/profile";
import { budgetMode, dealDropPercent, homeCurrency, type MoneySettings } from "@/lib/money/budget-core";
import type { BudgetSettingsDTO } from "@/lib/money/dto";
import { clearActivePicks, fragranceBudget, rerankActivePicks } from "@/lib/stores/service";
import { parsePrefs } from "@/lib/fragrance/prefs";
import { cleanIntent } from "@/lib/stores/intent";

const amount = (max: number) => z.number().min(0).max(max).nullable().optional();
const Schema = z.object({
  budgets: z.object({ INR: amount(1e9), CAD: amount(1e8) }).optional(),
  budgetMode: z.enum(["separate", "converted"]).optional(),
  homeCurrency: z.enum(["INR", "CAD"]).optional(),
  dealDropPercent: z.number().min(1).max(90).optional(),
  shopDepartment: z.enum(["men", "women", "all"]).optional(),
  /** "What are you looking for?"; null or blank clears it. */
  shopIntent: z.string().max(400).nullable().optional(),
  /** Fragrance & caps limits; null or 0 clears one (back to the usual limit). */
  fragrance: z.object({ monthly: amount(1e8), perBottle: amount(1e7), designer: amount(1e7), caps: amount(1e7) }).optional(),
});

function dto(s: MoneySettings, userId: string): BudgetSettingsDTO {
  const f = fragranceBudget(userId);
  return {
    fragrance: { currency: f.currency, monthly: f.monthly, perBottle: f.perBottle, designer: f.designer, caps: f.caps, spent: f.spent, defaults: f.defaults },
    budgets: { INR: s.budgets?.INR, CAD: s.budgets?.CAD },
    budgetMode: budgetMode(s),
    homeCurrency: homeCurrency(s),
    dealDropPercent: dealDropPercent(s),
  };
}

/** GET /api/shop/settings → BudgetSettingsDTO */
export const GET = handler(async (_req, user) => {
  return Response.json({ settings: dto(getProfile(user.id).settings as MoneySettings, user.id) }, { headers: { "cache-control": "no-store" } });
});

/** PATCH /api/shop/settings — budgets per currency (null clears), mode, home currency, deal-drop %. */
export const PATCH = handler(async (req, user) => {
  const body = await readJson(req, Schema);
  const current = (getProfile(user.id).settings ?? {}) as MoneySettings;
  const next: MoneySettings = { ...current };
  if (body.budgets) {
    const b = { ...(current.budgets ?? {}) };
    for (const k of ["INR", "CAD"] as const) {
      const v = body.budgets[k];
      if (v === null || v === 0) delete b[k];
      else if (v !== undefined) b[k] = v;
    }
    next.budgets = b;
  }
  if (body.budgetMode) next.budgetMode = body.budgetMode;
  if (body.homeCurrency) next.homeCurrency = body.homeCurrency;
  if (body.dealDropPercent != null) next.dealDropPercent = body.dealDropPercent;
  if (body.fragrance) {
    const { monthly, perBottle, designer, caps } = body.fragrance;
    const set = (v: number | null | undefined, apply: (n: number | undefined) => void) => {
      if (v === undefined) return;
      apply(v === null || v === 0 ? undefined : Math.round(v));
    };
    set(monthly, (n) => (n == null ? delete next.fragranceMonthly : (next.fragranceMonthly = n)));
    set(caps, (n) => (n == null ? delete next.capsMaxPrice : (next.capsMaxPrice = n)));
    set(designer, (n) => (n == null ? delete next.designerMaxPrice : (next.designerMaxPrice = n)));
    // Per bottle is the same value as Wardrobe → Perfumes → budget per bottle.
    set(perBottle, (n) => {
      const prefs = parsePrefs(current.fragrancePrefs, "INR");
      next.fragrancePrefs = { ...prefs, ...(next.fragrancePrefs ?? {}), maxPrice: n ?? null };
    });
  }
  if (body.shopDepartment && body.shopDepartment !== current.shopDepartment) {
    next.shopDepartment = body.shopDepartment;
    clearActivePicks(user.id); // picks from the other department no longer apply; wishlisted and dismissed stay
  }
  let intentChanged = false;
  if (body.shopIntent !== undefined) {
    const text = cleanIntent(body.shopIntent);
    if (text) next.shopIntent = text;
    else delete next.shopIntent;
    intentChanged = (current.shopIntent ?? "") !== text;
  }
  const saved = updateProfile(user.id, { settings: next });
  // Re-order the picks already found straight away (no network); the client then runs a fresh search.
  if (intentChanged) await rerankActivePicks(user.id);
  return Response.json({ settings: dto(saved.settings as MoneySettings, user.id) });
});
