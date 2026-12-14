import { describe, expect, it } from "vitest";
import { capsFromEnv, MANUAL_MIN_INTERVAL_MS, planRefresh } from "./caps";

const H = 3_600_000;
const caps = { perRefresh: 2, daily: 3, searchesPerCall: 4, pagesPerStore: 8 };

describe("refresh caps", () => {
  it("reads env with sane bounds", () => {
    expect(capsFromEnv({})).toEqual({ perRefresh: 6, daily: 40, searchesPerCall: 4, pagesPerStore: 8 });
    expect(capsFromEnv({ ATELIER_STORE_AI_DAILY_LIMIT: "0", ATELIER_STORE_AI_PER_REFRESH: "999", ATELIER_STORE_PAGES_PER_STORE: "x" })).toMatchObject({ daily: 0, perRefresh: 20, pagesPerStore: 8 });
  });
  it("runs oldest first and stops at the per-refresh cap", () => {
    const now = 100 * H;
    const p = planRefresh([{ id: "a", paused: false, lastRefreshedAt: 50 * H }, { id: "b", paused: false, lastRefreshedAt: null }, { id: "c", paused: false, lastRefreshedAt: 10 * H }], 0, caps, now, { manual: false });
    expect(p.run).toEqual(["b", "c"]);
    expect(p.skipped).toEqual([{ id: "a", reason: "refresh_cap" }]);
  });
  it("respects the daily cap, pauses and recent refreshes", () => {
    const now = 100 * H;
    const p = planRefresh([{ id: "a", paused: true, lastRefreshedAt: null }, { id: "b", paused: false, lastRefreshedAt: now - MANUAL_MIN_INTERVAL_MS / 2 }, { id: "c", paused: false, lastRefreshedAt: null }, { id: "d", paused: false, lastRefreshedAt: 1 }], 2, caps, now, { manual: true });
    expect(p.run).toEqual(["c"]);
    expect(Object.fromEntries(p.skipped.map((s) => [s.id, s.reason]))).toEqual({ a: "paused", b: "recent", d: "daily_cap" });
  });
  it("scheduled runs skip stores refreshed in the last 11 hours", () => {
    const p = planRefresh([{ id: "a", paused: false, lastRefreshedAt: 95 * H }], 0, caps, 100 * H, { manual: false });
    expect(p.skipped[0]).toEqual({ id: "a", reason: "recent" });
  });
  it("can target one store", () => {
    expect(planRefresh([{ id: "a", paused: false, lastRefreshedAt: null }, { id: "b", paused: false, lastRefreshedAt: null }], 0, caps, 0, { manual: true, only: "b" }).run).toEqual(["b"]);
  });
});
