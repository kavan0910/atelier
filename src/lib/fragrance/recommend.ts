import "server-only";
/**
 * "Perfumes to try": a grounded web search for perfumes you don't own that fit your taste (dupes, crowd-pleasers…),
 * your budget, the scent families your collection lacks and the coming weather. Product links are kept only when the
 * search really returned that page; each pick also gets store search links. Cached for 3 days per collection, taste,
 * budget and season; "Refresh" asks again. Falls back to the model's own knowledge (no product links) if the search
 * can't run.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { getProfile, updateProfile } from "@/lib/auth/profile";
import { generateObject, resolveProvider, searchWeb } from "@/lib/ai/provider";
import { aiPrefs } from "@/lib/ai/preferences";
import { designerLimitFor, extraCaps, departmentFrame } from "@/lib/stores/service";
import { getMoneySettings } from "@/lib/money/budget";
import { SCENT_FAMILIES, collectionGaps, type ScentFamily } from "./core";
import { ownedFragrances, userClimate } from "./service";
import { PERFUME_SHOPS, buildLinks, dismissKey, isDesignerHouse, parsePrefs, recommendPrompt, researchLink, type FragrancePrefs, type PerfumeRec } from "./prefs";

const TTL = 3 * 24 * 60 * 60 * 1000;
const TASK = "perfume_recs";

export function getPrefs(userId: string): FragrancePrefs {
  const s = getProfile(userId).settings ?? {};
  return parsePrefs(s.fragrancePrefs, extraCaps(userId).currency);
}

export function savePrefs(userId: string, patch: Partial<FragrancePrefs>): FragrancePrefs {
  const p = getProfile(userId);
  const next = parsePrefs({ ...getPrefs(userId), ...patch }, extraCaps(userId).currency);
  updateProfile(userId, { settings: { ...p.settings, fragrancePrefs: next } });
  return next;
}

/** The most a recommended bottle may cost: your own limit, else the Shop fragrance limit. */
/** The most a suggested bottle may cost (Me → Settings → Fragrance & caps; see extraLimit). */
export function perfumeCap(userId: string, prefs = getPrefs(userId)): number {
  void prefs;
  return extraCaps(userId).caps.fragrance;
}

const Answer = z.object({
  perfumes: z.array(
    z.object({
      name: z.string(),
      brand: z.string().nullable().optional(),
      inspiredBy: z.string().nullable().optional(),
      family: z.string().nullable().optional(),
      price: z.number().nullable().optional(),
      url: z.string().nullable().optional(),
      notes: z.string().nullable().optional(),
      longevity: z.string().nullable().optional(),
      fragranticaUrl: z.string().nullable().optional(),
      why: z.string(),
    }),
  ),
});

const SYSTEM = `You are a fragrance advisor who knows the market well, including popular dupes and inspired-by perfumes. Recommend real, currently sold perfumes only, at realistic prices. Use Fragrantica to check notes, ratings and how widely loved a perfume is. Answer in JSON only: {"perfumes":[{"name":"…","brand":"…","inspiredBy":"… or null","family":"fresh|aquatic|aromatic|woody|spicy|gourmand|floral|leather","notes":"bergamot, ambroxan, cedar","longevity":"7–9 hours","price":0,"url":"… or null","fragranticaUrl":"… or null","why":"…"}]}.`;

export type PerfumeRecs = { recs: PerfumeRec[]; cap: number; currency: "INR" | "CAD"; generatedAt: number; source: "search" | "knowledge" | "none"; message?: string };

/**
 * What the suggestions depend on: the collection's mix of scent families (not names: adding a perfume you were
 * shown, or saying no to one, filters the list instead of searching again), taste, budget and season.
 */
function cacheKey(mix: string, userId: string, prefs: FragrancePrefs, cap: number, season: string): string {
  const h = createHash("sha256").update(JSON.stringify([mix, prefs.styles, prefs.notes, cap, prefs.currency, season])).digest("hex").slice(0, 24);
  return `perfume_recs:v2:${userId}:${h}`;
}

function readCache(key: string, now: number): PerfumeRecs | null {
  const row = db.select().from(schema.aiCache).where(eq(schema.aiCache.key, key)).get();
  if (!row || row.expiresAt < now) return null;
  return (typeof row.value === "string" ? JSON.parse(row.value) : row.value) as PerfumeRecs;
}

const owns = (names: string[], r: { name: string }) => names.some((n) => n.length >= 4 && (r.name.toLowerCase().includes(n) || n.includes(r.name.toLowerCase())));

export async function recommendPerfumes(userId: string, opts: { fresh?: boolean } = {}, now = Date.now()): Promise<PerfumeRecs> {
  const prefs = getPrefs(userId);
  const cap = perfumeCap(userId, prefs);
  const climate = await userClimate(userId, now);
  const collection = await ownedFragrances(userId, now);
  const designerCap = prefs.styles.includes("designer") ? designerLimitFor(userId, prefs.currency, now) : 0;
  const key = cacheKey(`${collection.map((e) => e.family).sort().join(",")}|designer:${designerCap}`, userId, prefs, cap, climate.season);
  if (!opts.fresh) {
    const hit = readCache(key, now);
    if (hit) {
      const owned = collection.map((e) => e.name.toLowerCase());
      const no = new Set(prefs.dismissed);
      const recs = hit.recs.filter((r) => !no.has(dismissKey(r.name, r.brand)) && !owns(owned, r));
      if (recs.length >= 3) return { ...hit, recs };
    }
  }
  const empty = (message: string): PerfumeRecs => ({ recs: [], cap, currency: prefs.currency, generatedAt: now, source: "none", message });
  if (cap <= 0) return empty("This month's fragrance budget is spent, so there are no suggestions until next month. Change it in Me → Settings → Fragrance & caps.");
  if (!resolveProvider("auto")) return empty("Perfume suggestions need a Gemini or Anthropic key (Me → AI).");

  const frame = departmentFrame(getMoneySettings(userId).shopDepartment, getProfile(userId).bodyFrame);
  const who = frame === "masculine" ? "men's or unisex" : frame === "feminine" ? "women's or unisex" : "unisex";
  const prompt = recommendPrompt({ collection, prefs, cap, designerCap, climate, gaps: collectionGaps(collection, climate), who, country: prefs.currency === "INR" ? "India" : "Canada" });
  // Shops to buy from, plus Fragrantica and Parfumo for research (notes, ratings, "smells like").
  const domains = [...PERFUME_SHOPS[prefs.currency].map((s) => s.domain), "tatacliq.com", "fragrantica.com", "parfumo.com"];

  let raw: z.infer<typeof Answer>["perfumes"] = [];
  let sources: { url: string }[] = [];
  let source: PerfumeRecs["source"] = "search";
  try {
    const r = await searchWeb({ task: "shop", system: SYSTEM, prompt, domains, maxSearches: 5, schema: Answer, maxTokens: 6000, prefer: aiPrefs(userId).text });
    raw = r.data?.perfumes ?? [];
    sources = r.sources;
  } catch (e) {
    console.warn("[perfumes] search failed:", e instanceof Error ? e.message : e);
  }
  if (!raw.length) {
    source = "knowledge";
    try {
      raw = (await generateObject({ task: "gap", system: SYSTEM, parts: [{ type: "text", text: prompt }], schema: Answer, schemaName: "perfumes", maxTokens: 4000 })).perfumes;
    } catch (e) {
      console.warn("[perfumes] suggestions failed:", e instanceof Error ? e.message : e);
      return empty("Couldn't get perfume suggestions right now. Try Refresh in a minute.");
    }
  }

  const ownedNames = collection.map((e) => e.name.toLowerCase());
  const dismissed = new Set(prefs.dismissed);
  const seen = new Set<string>();
  const recs: PerfumeRec[] = [];
  for (const p of raw) {
    const name = p.name.trim().slice(0, 120);
    const brand = p.brand?.trim().slice(0, 80) || null;
    const k = dismissKey(name, brand);
    if (!name || seen.has(k) || dismissed.has(k) || owns(ownedNames, { name })) continue;
    const limit = designerCap > cap && isDesignerHouse(`${name} ${brand ?? ""}`) ? designerCap : cap;
    if (p.price != null && p.price > limit * 1.1) continue; // over budget
    seen.add(k);
    const family = SCENT_FAMILIES.includes((p.family ?? "") as ScentFamily) ? (p.family as ScentFamily) : null;
    recs.push({
      name,
      brand,
      inspiredBy: p.inspiredBy?.trim() || null,
      family,
      price: p.price != null && p.price > 0 ? Math.round(p.price) : null,
      currency: prefs.currency,
      why: p.why.trim().slice(0, 240),
      notes: p.notes?.trim().slice(0, 120) || null,
      longevity: p.longevity?.trim().slice(0, 40) || null,
      // The Fragrantica page the search found, else a Fragrantica search for it (always works).
      research: researchLink(p.fragranticaUrl, sources) ?? `https://www.fragrantica.com/search/?query=${encodeURIComponent(`${brand ? `${brand} ` : ""}${name}`)}`,
      links: buildLinks({ name, brand, url: p.url }, sources, prefs.currency),
    });
    if (recs.length >= 8) break;
  }
  const out: PerfumeRecs = { recs, cap, currency: prefs.currency, generatedAt: now, source };
  if (recs.length) db.insert(schema.aiCache).values({ key, task: TASK, value: out as never, expiresAt: now + TTL }).onConflictDoUpdate({ target: schema.aiCache.key, set: { value: out as never, expiresAt: now + TTL } }).run();
  return out;
}

/** "Not for me": never suggest it again. */
export function dismissRec(userId: string, name: string, brand: string | null): FragrancePrefs {
  const prefs = getPrefs(userId);
  return savePrefs(userId, { dismissed: [...prefs.dismissed, dismissKey(name, brand)] });
}
