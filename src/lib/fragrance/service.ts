import "server-only";
/**
 * Your perfume collection (kept in profile settings; small) and the context for advice: each perfume is sorted into
 * a scent family once by the AI (name and brand → family, seasons, day/evening), with a keyword guess as the
 * fallback. The coming week's weather at your Today location (or home city) and the season make the "climate"
 * that daily scent picks and buying advice use. Shop perfume picks get a family the same way, cached per URL.
 */
import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { getProfile, updateProfile } from "@/lib/auth/profile";
import { generateObject, resolveProvider } from "@/lib/ai/provider";
import { getWeather } from "@/lib/weather";
import { parseTodayLocation } from "@/lib/weather/location-pref";
import { FAMILY_SEASONS, SCENT_FAMILIES, climateFrom, guessFamily, seasonFor, type Climate, type FragranceEntry, type ScentFamily } from "./core";

export const MAX_FRAGRANCES = 60;
const SEASONS = ["summer", "monsoon", "autumn", "winter", "spring"] as const;

export class FragranceInputError extends Error {}

export function listFragrances(userId: string): FragranceEntry[] {
  return getProfile(userId).settings?.fragrances ?? [];
}

/**
 * Everything the person owns: the Perfumes list plus perfumes added to the wardrobe as pieces (filed under
 * accessories), so suggestions never repeat a bottle they have. Wardrobe perfumes get their scent family from a cached
 * AI answer (or the name) the first time they're seen.
 */
export async function ownedFragrances(userId: string, now = Date.now()): Promise<FragranceEntry[]> {
  const list = listFragrances(userId);
  const have = new Set(list.map((e) => e.name.toLowerCase()));
  const pieces = db
    .select({ id: schema.items.id, name: schema.items.name, brand: schema.items.brand, category: schema.items.category, createdAt: schema.items.createdAt })
    .from(schema.items)
    .where(and(eq(schema.items.userId, userId), eq(schema.items.status, "owned")))
    .all()
    .filter((i) => /\b(fragrances?|perfumes?|colognes?|parfum|attars?|edp|edt|eau de)\b/i.test(`${i.category} ${i.name}`));
  for (const p of pieces) {
    const name = p.name.replace(/\s+(perfume|fragrance|cologne|bottle)(\s+bottle)?$/i, "").trim() || p.name;
    if (have.has(name.toLowerCase())) continue;
    const c = await classifyCached(name, p.brand, now);
    list.push({ id: `item:${p.id}`, name, brand: p.brand, ...c, addedAt: p.createdAt });
    have.add(name.toLowerCase());
  }
  return list;
}

const CLASSIFY_TTL = 365 * 24 * 60 * 60 * 1000;
async function classifyCached(name: string, brand: string | null, now: number): Promise<Pick<FragranceEntry, "family" | "seasons" | "time">> {
  const key = `fragrance_class:v1:${`${name}|${brand ?? ""}`.toLowerCase()}`;
  try {
    const row = db.select().from(schema.aiCache).where(eq(schema.aiCache.key, key)).get();
    if (row && row.expiresAt > now) return (typeof row.value === "string" ? JSON.parse(row.value) : row.value) as Pick<FragranceEntry, "family" | "seasons" | "time">;
  } catch {
    /* no cache table */
  }
  const c = await classify(name, brand);
  try {
    db.insert(schema.aiCache).values({ key, task: "fragrance_class", value: c as never, expiresAt: now + CLASSIFY_TTL }).onConflictDoUpdate({ target: schema.aiCache.key, set: { value: c as never, expiresAt: now + CLASSIFY_TTL } }).run();
  } catch {
    /* fine without the cache */
  }
  return c;
}

function save(userId: string, list: FragranceEntry[]) {
  const p = getProfile(userId);
  updateProfile(userId, { settings: { ...p.settings, fragrances: list } });
}

const Classified = z.object({ family: z.enum(SCENT_FAMILIES as [ScentFamily, ...ScentFamily[]]), seasons: z.array(z.enum(SEASONS)).max(5), time: z.enum(["day", "evening", "any"]) });

const CLASSIFY_SYSTEM = `You are a fragrance expert. Given a perfume's name and brand, say its main scent family, the seasons it suits and whether it's for day, evening or any time.
Families: fresh (citrus, bright), aquatic (marine, blue), aromatic (lavender, herbs, fougère, green), woody (cedar, sandalwood, vetiver, musk), spicy (amber, oriental, warm spices, incense), gourmand (vanilla, tonka, sweet), floral, leather (leather, oud, tobacco, smoky).
Seasons: summer, monsoon (hot and humid rainy season), autumn, winter, spring. Use what is known about the actual perfume; if unknown, infer from the name.`;

async function classify(name: string, brand: string | null): Promise<Pick<FragranceEntry, "family" | "seasons" | "time">> {
  const guess = guessFamily(`${name} ${brand ?? ""}`);
  if (resolveProvider("auto")) {
    try {
      const r = await generateObject({ task: "tagger", system: CLASSIFY_SYSTEM, parts: [{ type: "text", text: `Perfume: ${name}${brand ? ` by ${brand}` : ""}` }], schema: Classified, schemaName: "fragrance", maxTokens: 300 });
      return { family: r.family, seasons: r.seasons.length ? r.seasons : FAMILY_SEASONS[r.family], time: r.time };
    } catch (e) {
      console.warn("[fragrance] classify failed:", e instanceof Error ? e.message : e);
    }
  }
  const family = guess ?? "aromatic";
  return { family, seasons: FAMILY_SEASONS[family], time: ["spicy", "leather", "gourmand"].includes(family) ? "evening" : "any" };
}

export async function addFragrance(userId: string, input: { name: string; brand?: string | null }): Promise<FragranceEntry[]> {
  const name = input.name.replace(/\s+/g, " ").trim().slice(0, 120);
  const brand = input.brand?.replace(/\s+/g, " ").trim().slice(0, 80) || null;
  if (!name) throw new FragranceInputError("Type the perfume's name.");
  const list = listFragrances(userId);
  if (list.length >= MAX_FRAGRANCES) throw new FragranceInputError(`You can keep up to ${MAX_FRAGRANCES} perfumes.`);
  const key = `${name} ${brand ?? ""}`.toLowerCase();
  if (list.some((e) => `${e.name} ${e.brand ?? ""}`.toLowerCase() === key)) throw new FragranceInputError(`${name} is already in your collection.`);
  const c = await classify(name, brand);
  const entry: FragranceEntry = { id: `frg_${crypto.randomUUID().slice(0, 12)}`, name, brand, ...c, addedAt: Date.now() };
  const next = [...listFragrances(userId), entry]; // re-read: the AI call took a moment
  save(userId, next);
  return next;
}

export function removeFragrance(userId: string, id: string): FragranceEntry[] {
  const next = listFragrances(userId).filter((e) => e.id !== id);
  save(userId, next);
  return next;
}

/** Where the user is, for weather: their Today location, else the home city. */
function placeOf(userId: string): { name: string; lat: number; lon: number } | null {
  const s = getProfile(userId).settings ?? {};
  const loc = parseTodayLocation(s.todayLocation);
  if (loc?.mode === "place") return loc.place;
  if (loc?.mode === "device" && loc.last) return loc.last;
  return s.homeCity ?? null;
}

const climateMemo = (): Map<string, { at: number; c: Climate }> => ((globalThis as unknown as { __atelierClimate?: Map<string, { at: number; c: Climate }> }).__atelierClimate ??= new Map());

/** The coming week's climate where the user is (memoised for an hour). Falls back to the season alone. */
export async function userClimate(userId: string, now = Date.now()): Promise<Climate> {
  const memo = climateMemo().get(userId);
  if (memo && now - memo.at < 60 * 60 * 1000) return memo.c;
  const place = placeOf(userId);
  const season = seasonFor(new Date(now), place);
  let c = climateFrom([], season);
  if (place) {
    try {
      const report = await getWeather(place.lat, place.lon, place.name);
      c = climateFrom(report.daily.slice(0, 7), season);
    } catch {
      /* season only */
    }
  }
  climateMemo().set(userId, { at: now, c });
  return c;
}

// ───────────── shop perfumes: scent family per product ─────────────

const TASK = "scent";
const TTL = 180 * 24 * 60 * 60 * 1000;
const keyOf = (url: string) => `scent:v1:${url}`;
const Batch = z.object({ items: z.array(z.object({ index: z.number().int(), family: z.enum(SCENT_FAMILIES as [ScentFamily, ...ScentFamily[]]) })) });

/** Scent family for each shop product (cache, then the AI in one batch, then a keyword guess). */
export async function productFamilies(cands: readonly { url: string; name: string; brand: string | null }[], now = Date.now()): Promise<Map<string, ScentFamily | null>> {
  const out = new Map<string, ScentFamily | null>();
  if (!cands.length) return out;
  try {
    for (const r of db.select().from(schema.aiCache).where(and(eq(schema.aiCache.task, TASK), inArray(schema.aiCache.key, cands.map((c) => keyOf(c.url))))).all()) {
      if (r.expiresAt > now) out.set(r.key.slice("scent:v1:".length), String(r.value).replace(/"/g, "") as ScentFamily);
    }
  } catch {
    /* no cache table */
  }
  const todo = cands.filter((c) => !out.has(c.url));
  if (todo.length && resolveProvider("auto")) {
    try {
      const parts = [{ type: "text" as const, text: todo.map((c, i) => `Product ${i}: ${c.name}${c.brand ? ` by ${c.brand}` : ""} (${c.url})`).join("\n") + `\nReturn {"items":[{"index":0,"family":"woody"}]} with one entry per product (0 to ${todo.length - 1}).` }];
      const r = await generateObject({ task: "tagger", system: CLASSIFY_SYSTEM, parts, schema: Batch, schemaName: "scent_families", maxTokens: 1500 });
      for (const it of r.items) {
        const c = todo[it.index];
        if (!c) continue;
        out.set(c.url, it.family);
        db.insert(schema.aiCache).values({ key: keyOf(c.url), task: TASK, value: it.family as never, expiresAt: now + TTL }).onConflictDoUpdate({ target: schema.aiCache.key, set: { value: it.family as never, expiresAt: now + TTL } }).run();
      }
    } catch (e) {
      console.warn("[fragrance] product families failed:", e instanceof Error ? e.message : e);
    }
  }
  for (const c of cands) if (!out.has(c.url)) out.set(c.url, guessFamily(c.name));
  return out;
}
