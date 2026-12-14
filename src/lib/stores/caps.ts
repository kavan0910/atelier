/**
 * Cost caps for store refreshes (pure). Each store searched = one AI call (with a few web searches inside it).
 *
 *   ATELIER_STORE_AI_PER_REFRESH   stores searched per refresh run            (default 3)
 *   ATELIER_STORE_AI_DAILY_LIMIT   AI calls per user per local day            (default 10)
 *   ATELIER_STORE_SEARCHES_PER_CALL web searches the model may run per call   (default 4)
 *   ATELIER_STORE_PAGES_PER_STORE  product pages read per store per refresh   (default 8)
 */
export type StoreCaps = { perRefresh: number; daily: number; searchesPerCall: number; pagesPerStore: number };

const int = (v: string | undefined, fallback: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) && v?.trim() ? Math.min(max, Math.max(min, Math.floor(n))) : fallback;
};

export function capsFromEnv(env: Record<string, string | undefined> = process.env): StoreCaps {
  return {
    perRefresh: int(env.ATELIER_STORE_AI_PER_REFRESH, 6, 1, 20),
    daily: int(env.ATELIER_STORE_AI_DAILY_LIMIT, 40, 0, 500),
    searchesPerCall: int(env.ATELIER_STORE_SEARCHES_PER_CALL, 4, 1, 10),
    pagesPerStore: int(env.ATELIER_STORE_PAGES_PER_STORE, 8, 1, 30),
  };
}

/** A manual "Find picks now" can't re-search the same store more often than this. */
export const MANUAL_MIN_INTERVAL_MS = 10 * 60 * 1000;
/** The scheduled job skips stores refreshed more recently than this. */
export const SCHEDULED_MIN_INTERVAL_MS = 11 * 60 * 60 * 1000;

export type PlanStore = { id: string; paused: boolean; lastRefreshedAt: number | null };
export type SkipReason = "paused" | "recent" | "daily_cap" | "refresh_cap";
export type RefreshPlan = { run: string[]; skipped: { id: string; reason: SkipReason }[] };

/**
 * Which stores to search now. Oldest-refreshed first; paused stores never; stores refreshed recently wait; the
 * per-refresh and per-day AI call caps stop the rest.
 */
export function planRefresh(stores: readonly PlanStore[], usedToday: number, caps: StoreCaps, now: number, opts: { manual: boolean; only?: string } = { manual: false }): RefreshPlan {
  const minGap = opts.manual ? MANUAL_MIN_INTERVAL_MS : SCHEDULED_MIN_INTERVAL_MS;
  const ordered = [...stores].filter((s) => !opts.only || s.id === opts.only).sort((a, b) => (a.lastRefreshedAt ?? 0) - (b.lastRefreshedAt ?? 0) || a.id.localeCompare(b.id));
  const plan: RefreshPlan = { run: [], skipped: [] };
  let left = Math.max(0, caps.daily - usedToday);
  for (const s of ordered) {
    if (s.paused) plan.skipped.push({ id: s.id, reason: "paused" });
    else if (s.lastRefreshedAt != null && now - s.lastRefreshedAt < minGap) plan.skipped.push({ id: s.id, reason: "recent" });
    else if (left <= 0) plan.skipped.push({ id: s.id, reason: "daily_cap" });
    else if (plan.run.length >= caps.perRefresh) plan.skipped.push({ id: s.id, reason: "refresh_cap" });
    else {
      plan.run.push(s.id);
      left--;
    }
  }
  return plan;
}

/** Local-day key for the daily counter. */
export function dayKey(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
