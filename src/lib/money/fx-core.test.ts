import { describe, expect, it, vi } from "vitest";
import { FALLBACK_RATES } from "./currency";
import { frankfurterUrl, parseFrankfurter, resolveRates, FX_FRESH_MS, FX_MAX_STALE_MS, type CachedRates } from "./fx-core";

const NOW = Date.UTC(2026, 10, 28);
const ok = (body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
const fail = () => vi.fn(async () => { throw new TypeError("network down"); }) as unknown as typeof fetch;

function deps(fetchImpl: typeof fetch, cache: CachedRates | null = null) {
  const writes: CachedRates[] = [];
  return { d: { now: NOW, fetchImpl, readCache: () => cache, writeCache: (r: CachedRates) => void writes.push(r) }, writes };
}

describe("frankfurter", () => {
  it("builds the v1 URL with base + symbols", () => {
    const u = new URL(frankfurterUrl("CAD", ["INR", "USD", "CAD"]));
    expect(u.host).toBe("api.frankfurter.dev");
    expect(u.pathname).toBe("/v1/latest");
    expect(u.searchParams.get("base")).toBe("CAD");
    expect(u.searchParams.get("symbols")).toBe("INR,USD");
  });
  it("parses and validates responses", () => {
    expect(parseFrankfurter({ base: "CAD", rates: { INR: 65.3, USD: 0.7, bad: 1, ZZZ: -1 } }, "CAD")).toEqual({ CAD: 1, INR: 65.3, USD: 0.7 });
    expect(() => parseFrankfurter({ base: "EUR", rates: { INR: 1 } }, "CAD")).toThrow();
    expect(() => parseFrankfurter({ base: "CAD", rates: {} }, "CAD")).toThrow();
    expect(() => parseFrankfurter(null, "CAD")).toThrow();
  });
});

describe("resolveRates", () => {
  it("returns a fresh cache without fetching", async () => {
    const f = ok({});
    const { d } = deps(f, { base: "CAD", rates: { CAD: 1, INR: 64 }, fetchedAt: NOW - FX_FRESH_MS + 1000 });
    const r = await resolveRates(d);
    expect(r.source).toBe("cache");
    expect(r.rates.INR).toBe(64);
    expect(f).not.toHaveBeenCalled();
  });
  it("fetches live when the cache is old and writes it back", async () => {
    const { d, writes } = deps(ok({ base: "CAD", rates: { INR: 66 } }), { base: "CAD", rates: { INR: 60 }, fetchedAt: NOW - FX_FRESH_MS - 1 });
    const r = await resolveRates(d);
    expect(r).toMatchObject({ source: "live", fetchedAt: NOW, rates: { CAD: 1, INR: 66 } });
    expect(writes).toHaveLength(1);
  });
  it("falls back to a cache ≤ 7 days old when the API fails", async () => {
    const { d } = deps(fail(), { base: "CAD", rates: { INR: 61 }, fetchedAt: NOW - FX_MAX_STALE_MS });
    const r = await resolveRates(d);
    expect(r.source).toBe("cache");
    expect(r.rates.INR).toBe(61);
    expect(r.warning).toBeUndefined();
  });
  it("falls back to the hard-coded table with a warning when the cache is too old", async () => {
    const { d } = deps(fail(), { base: "CAD", rates: { INR: 61 }, fetchedAt: NOW - FX_MAX_STALE_MS - 1 });
    const r = await resolveRates(d);
    expect(r.source).toBe("fallback");
    expect(r.rates).toEqual(FALLBACK_RATES.rates);
    expect(r.warning).toMatch(/last-known/);
  });
  it("treats HTTP errors and bad bodies as failures", async () => {
    const http500 = vi.fn(async () => new Response("x", { status: 500 })) as unknown as typeof fetch;
    expect((await resolveRates(deps(http500).d)).source).toBe("fallback");
    expect((await resolveRates(deps(ok({ nope: 1 })).d)).source).toBe("fallback");
  });
  it("force bypasses a fresh cache", async () => {
    const f = ok({ base: "CAD", rates: { INR: 70 } });
    const { d } = deps(f, { base: "CAD", rates: { INR: 64 }, fetchedAt: NOW });
    expect((await resolveRates({ ...d, force: true })).rates.INR).toBe(70);
    expect(f).toHaveBeenCalledOnce();
  });
});
