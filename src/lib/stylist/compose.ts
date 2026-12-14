import "server-only";
/**
 * Stylist service: rules filter → AI (Claude or Gemini; else heuristic) → validate/repair → persist (SPEC §8).
 * All functions are user-scoped; callers get the user from `requireUser()`.
 */
import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { listItems, type Item } from "@/lib/wardrobe/queries";
import { aiStatus, generateObject } from "@/lib/ai/provider";
import type { RecommendationContext } from "@/lib/db/schema";
import { canComposeLook, filterCandidates, normalizeOccasion, toLocalDate } from "./rules";
import { composeHeuristic } from "./heuristic";
import { finalizeLooks } from "./finalize";
import { composeWithAi } from "./ai-composer";
import { plainCopy } from "@/lib/copy";
import { toPairMap } from "./pairs";
import { getIndianWear } from "@/lib/wardrobe/indian-wear-server";
import { isWearable } from "@/lib/wardrobe/care";
import { imageUrlFor, type LookDTO, type LookItemDTO, type LooksBatchDTO } from "./dto";
import type { ComposedLook, PairScoreMap, StylistContext, WearRecord } from "./types";

export type GenerateInput = {
  date: string;
  occasion: string;
  location?: RecommendationContext["location"];
  weather?: RecommendationContext["weather"];
  /** Reshuffle: avoid the looks of this batch. */
  excludeBatchId?: string;
  /** Phase 3 seen-by hook (accepted, unused). */
  attendees?: string[];
  /** Instant draft: the built-in heuristic stylist only (no AI call), marked as a draft. */
  quick?: boolean;
};

const WEAR_LOOKBACK_DAYS = 45;

function newId(prefix: string): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function toItemDTO(i: Item): LookItemDTO {
  return {
    id: i.id,
    name: i.name || i.category,
    categoryGroup: i.categoryGroup,
    category: i.category,
    colors: i.colors,
    pattern: i.pattern,
    imageUrl: imageUrlFor(i.cutoutImage ?? i.originalImage),
  };
}

function loadWears(userId: string, date: string): WearRecord[] {
  return db
    .select({ itemIds: schema.wears.itemIds, wornOn: schema.wears.wornOn, attendees: schema.wears.attendees })
    .from(schema.wears)
    .where(and(eq(schema.wears.userId, userId), gte(schema.wears.wornOn, shiftDate(date, -WEAR_LOOKBACK_DAYS))))
    .all();
}

function loadPairScores(userId: string, ids: string[]): PairScoreMap {
  if (ids.length < 2) return new Map();
  const rows = db
    .select({ a: schema.pairScores.a, b: schema.pairScores.b, score: schema.pairScores.score })
    .from(schema.pairScores)
    .where(and(eq(schema.pairScores.userId, userId), inArray(schema.pairScores.a, ids)))
    .all();
  const set = new Set(ids);
  return toPairMap(rows.filter((r) => set.has(r.b)));
}

function loadProfile(userId: string) {
  return db
    .select({ settings: schema.profiles.settings, tasteProfile: schema.profiles.tasteProfile })
    .from(schema.profiles)
    .where(eq(schema.profiles.userId, userId))
    .get();
}

function batchLooks(userId: string, batchId: string) {
  return db
    .select()
    .from(schema.looks)
    .where(and(eq(schema.looks.userId, userId), eq(schema.looks.batchId, batchId)))
    .all();
}

function hydrate(userId: string, rows: (typeof schema.looks.$inferSelect)[]): LookDTO[] {
  const ids = [...new Set(rows.flatMap((r) => r.itemIds))];
  const items = ids.length
    ? db.select().from(schema.items).where(and(eq(schema.items.userId, userId), inArray(schema.items.id, ids))).all()
    : [];
  const byId = new Map(items.map((i) => [i.id, i]));
  const order = { safe: 0, elevated: 1, wildcard: 2 } as const;
  return [...rows]
    .sort((a, b) => order[a.tier] - order[b.tier])
    .map((r) => ({
      id: r.id,
      tier: r.tier,
      reason: plainCopy(r.reason), // looks saved before the copy rules may still hold dashes
      itemIds: r.itemIds,
      // An item deleted since the look was made is simply dropped from the card.
      items: r.itemIds.map((id) => byId.get(id)).filter((i): i is Item => !!i).map(toItemDTO),
    }));
}

export async function generateLooks(userId: string, input: GenerateInput): Promise<LooksBatchDTO> {
  const context: RecommendationContext = {
    date: input.date,
    occasion: input.occasion,
    ...(input.location ? { location: input.location } : {}),
    ...(input.weather ? { weather: input.weather } : {}),
    ...(input.quick ? { draft: true } : {}),
  };
  const ctx: StylistContext = {
    date: input.date,
    occasion: input.occasion,
    weather: input.weather ?? null,
    attendees: input.attendees,
    indianWear: getIndianWear(userId).on,
  };

  // Things you dress in: a perfume is never part of an outfit.
  const owned = listItems(userId, { status: "owned" }).filter(isWearable);
  const wears = loadWears(userId, input.date);
  const profile = loadProfile(userId);
  const { candidates } = filterCandidates(owned, ctx, { wears, cooldownOverrides: profile?.settings?.cooldownOverrides });
  const stats = { owned: owned.length, candidates: candidates.length };

  if (!canComposeLook(candidates)) {
    return {
      status: "insufficient",
      batchId: null,
      context,
      looks: [],
      source: null,
      stats,
      message: canComposeLook(owned)
        ? `Nothing clean and rested suits ${normalizeOccasion(input.occasion)} in this weather. Mark a few pieces clean or try another occasion.`
        : "Add a few more pieces: at least a top, a bottom (or a one-piece) and a pair of shoes.",
    };
  }

  const exclude = input.excludeBatchId ? batchLooks(userId, input.excludeBatchId).map((l) => l.itemIds) : [];
  const pairScores = loadPairScores(userId, candidates.map((c) => c.id));
  const batchId = newId("batch");
  const heuristicOpts = { pairScores, wears, exclude, seed: input.excludeBatchId ? batchId : undefined };

  let proposed: ComposedLook[] = [];
  let source: "claude" | "heuristic" = "heuristic";
  const prefer = profile?.settings?.aiProvider;
  if (!input.quick && aiStatus({ text: prefer }).text !== null) {
    try {
      proposed = await composeWithAi(
        generateObject,
        candidates,
        ctx,
        { tasteProfile: profile?.tasteProfile, pairScores, avoid: exclude },
        prefer,
      );
      // DTO label for "AI-composed" (kept as "claude" for UI compatibility even when Gemini served it).
      source = "claude";
    } catch (e) {
      console.warn("[stylist] AI composition failed, using heuristic:", e instanceof Error ? e.message : e);
    }
  }
  if (source === "heuristic") proposed = composeHeuristic(candidates, ctx, heuristicOpts);

  const { looks } = finalizeLooks(proposed, candidates, ctx, heuristicOpts);
  if (!looks.length) {
    return { status: "insufficient", batchId: null, context, looks: [], source: null, stats, message: "Couldn't put a complete look together from today's pieces." };
  }

  const now = Date.now();
  const rows = looks.map((l) => ({
    id: newId("look"),
    userId,
    tier: l.tier,
    itemIds: l.itemIds,
    reason: l.reason,
    context,
    batchId,
    createdAt: now,
  }));
  db.insert(schema.looks).values(rows).run();
  return { status: "ok", batchId, context, looks: hydrate(userId, rows), source, stats, ...(input.quick ? { draft: true } : {}) };
}

// ───────────── fast occasion switching ─────────────

const inflight = (): Map<string, Promise<LooksBatchDTO>> => ((globalThis as unknown as { __atelierCompose?: Map<string, Promise<LooksBatchDTO>> }).__atelierCompose ??= new Map());

/**
 * generateLooks, shared: a second request for the same user, day and occasion while one is being composed (a
 * background pre-compose, or a double tap) waits for that one instead of starting another AI call. Reshuffles and
 * drafts are never shared.
 */
export function composeShared(userId: string, input: GenerateInput): Promise<LooksBatchDTO> {
  if (input.excludeBatchId || input.quick) return generateLooks(userId, input);
  const key = `${userId}|${input.date}|${normalizeOccasion(input.occasion)}`;
  const running = inflight().get(key);
  if (running) return running;
  const job = generateLooks(userId, input).finally(() => inflight().delete(key));
  inflight().set(key, job);
  return job;
}

/** Occasions to pre-compose: the ones you've dressed for most in the last 30 days, else Casual, Date, Office. */
export function likelyOccasions(userId: string, except: string, n = 3, now = Date.now()): string[] {
  const since = now - 30 * 24 * 60 * 60 * 1000;
  const counts = new Map<string, { label: string; n: number }>();
  for (const l of db.select({ context: schema.looks.context, tier: schema.looks.tier }).from(schema.looks).where(and(eq(schema.looks.userId, userId), gte(schema.looks.createdAt, since))).all()) {
    if (l.tier !== "safe") continue; // one per batch
    const k = normalizeOccasion(l.context.occasion);
    const c = counts.get(k) ?? { label: l.context.occasion, n: 0 };
    c.n++;
    counts.set(k, c);
  }
  const skip = normalizeOccasion(except);
  const ranked = [...counts.entries()].filter(([k]) => k !== skip).sort((a, b) => b[1].n - a[1].n).map(([, v]) => v.label);
  for (const d of ["Casual", "Date", "Office"]) if (ranked.length < n && normalizeOccasion(d) !== skip && !ranked.some((r) => normalizeOccasion(r) === normalizeOccasion(d))) ranked.push(d);
  return ranked.slice(0, n);
}

/**
 * Compose looks for other likely occasions in the background, one at a time, so switching to them later is
 * instant. Skips occasions that already have AI looks for the day. Never throws.
 */
export async function prefetchOccasions(userId: string, base: GenerateInput, occasions: readonly string[]): Promise<void> {
  for (const occasion of occasions) {
    try {
      if (getLatestBatch(userId, base.date, occasion, { final: true })) continue;
      await composeShared(userId, { ...base, occasion, excludeBatchId: undefined, quick: false });
    } catch (e) {
      console.warn("[stylist] pre-compose failed:", occasion, e instanceof Error ? e.message : e);
    }
  }
}

/** Most recent batch for a date (optionally a specific occasion), for restoring the Today screen. */
export function getLatestBatch(userId: string, date: string, occasion?: string, opts: { final?: boolean } = {}): LooksBatchDTO | null {
  const recent = db
    .select()
    .from(schema.looks)
    .where(eq(schema.looks.userId, userId))
    .orderBy(desc(schema.looks.createdAt))
    .limit(60)
    .all();
  const match = recent.find(
    (l) => l.context.date === date && (!occasion || l.context.occasion.toLowerCase() === occasion.toLowerCase()) && !(opts.final && l.context.draft),
  );
  if (!match) return null;
  const rows = recent.filter((l) => l.batchId === match.batchId);
  const owned = listItems(userId, { status: "owned" }).length;
  return {
    status: "ok",
    batchId: match.batchId,
    context: match.context,
    looks: hydrate(userId, rows),
    source: null,
    stats: { owned, candidates: owned },
    ...(match.context.draft ? { draft: true } : {}),
  };
}

/** Latest batch for the server's local today (the server runs on the owner's Mac). */
export function getTodaysBatch(userId: string): LooksBatchDTO | null {
  return getLatestBatch(userId, toLocalDate(Date.now()));
}

export function getLook(userId: string, lookId: string) {
  return db
    .select()
    .from(schema.looks)
    .where(and(eq(schema.looks.userId, userId), eq(schema.looks.id, lookId)))
    .get();
}
