import { z } from "zod";
import { handler, readJson } from "@/lib/wardrobe/http";
import { getPrefs, perfumeCap, savePrefs } from "@/lib/fragrance/recommend";
import { FRAGRANCE_STYLES, type FragranceStyle } from "@/lib/fragrance/prefs";

const Patch = z.object({
  styles: z.array(z.enum(FRAGRANCE_STYLES as [FragranceStyle, ...FragranceStyle[]])).max(5).optional(),
  maxPrice: z.number().positive().max(10_000_000).nullable().optional(),
  notes: z.string().max(300).optional(),
});

/** GET /api/fragrances/prefs → { prefs, cap } (your perfume taste and the per-bottle limit in effect). */
export const GET = handler(async (_req, user) => {
  const prefs = getPrefs(user.id);
  return Response.json({ prefs, cap: perfumeCap(user.id, prefs) }, { headers: { "cache-control": "no-store" } });
});

/** PUT { styles?, maxPrice?, notes? } → { prefs, cap }. */
export const PUT = handler(async (req, user) => {
  const prefs = savePrefs(user.id, await readJson(req, Patch));
  return Response.json({ prefs, cap: perfumeCap(user.id, prefs) });
});
