/**
 * FX rate resolution with injectable I/O (unit-tested without network or DB).
 * Order: fresh cache (< 12h) → Frankfurter API → cached row ≤ 7 days → hard-coded last-known table + warning.
 */
import { FALLBACK_RATES, FALLBACK_RATES_DATE, FX_BASE, FX_SYMBOLS, type RateTable, type ResolvedRates } from "./currency";

/** Frankfurter (ECB reference rates, free, no key). `api.frankfurter.app` now 301s here. */
export const FRANKFURTER_URL = "https://api.frankfurter.dev/v1/latest";
export const FX_FRESH_MS = 12 * 60 * 60 * 1000;
export const FX_MAX_STALE_MS = 7 * 24 * 60 * 60 * 1000;

export type CachedRates = { base: string; rates: Record<string, number>; fetchedAt: number };

export type FxDeps = {
  now: number;
  fetchImpl: typeof fetch;
  readCache: (base: string) => CachedRates | null | undefined;
  writeCache: (row: CachedRates) => void;
  timeoutMs?: number;
  /** Skip the fresh-cache shortcut (used by the background job). */
  force?: boolean;
};

export function frankfurterUrl(base = FX_BASE, symbols: readonly string[] = FX_SYMBOLS): string {
  const qs = new URLSearchParams({ base, symbols: symbols.filter((s) => s !== base).join(",") });
  return `${FRANKFURTER_URL}?${qs}`;
}

/** Validate a Frankfurter response body → rates (including base = 1). Throws on anything unexpected. */
export function parseFrankfurter(body: unknown, base: string): Record<string, number> {
  if (!body || typeof body !== "object") throw new Error("FX: empty response");
  const b = body as { base?: unknown; rates?: unknown };
  if (b.base !== base || !b.rates || typeof b.rates !== "object") throw new Error("FX: unexpected response shape");
  const rates: Record<string, number> = { [base]: 1 };
  for (const [k, v] of Object.entries(b.rates as Record<string, unknown>)) {
    if (/^[A-Z]{3}$/.test(k) && typeof v === "number" && Number.isFinite(v) && v > 0) rates[k] = v;
  }
  if (Object.keys(rates).length < 2) throw new Error("FX: no usable rates");
  return rates;
}

export async function fetchRates(deps: Pick<FxDeps, "fetchImpl" | "timeoutMs">, base = FX_BASE): Promise<Record<string, number>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? 6000);
  try {
    const res = await deps.fetchImpl(frankfurterUrl(base), {
      signal: controller.signal,
      headers: { accept: "application/json", "user-agent": "Atelier/1.0 (personal wardrobe app)" },
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`FX: HTTP ${res.status}`);
    return parseFrankfurter(await res.json(), base);
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveRates(deps: FxDeps, base = FX_BASE): Promise<ResolvedRates> {
  let cached: CachedRates | null = null;
  try {
    cached = deps.readCache(base) ?? null;
  } catch {
    cached = null;
  }
  if (!deps.force && cached && deps.now - cached.fetchedAt < FX_FRESH_MS) {
    return { base, rates: cached.rates, source: "cache", fetchedAt: cached.fetchedAt };
  }
  try {
    const rates = await fetchRates(deps, base);
    const row = { base, rates, fetchedAt: deps.now };
    try {
      deps.writeCache(row);
    } catch {
      /* cache write is best-effort */
    }
    return { ...row, source: "live" };
  } catch {
    if (cached && deps.now - cached.fetchedAt <= FX_MAX_STALE_MS) {
      return { base, rates: cached.rates, source: "cache", fetchedAt: cached.fetchedAt };
    }
    // Only a CAD-based table is shipped; convertWith() crosses through any base, so that is fine.
    const fb: RateTable = FALLBACK_RATES;
    return {
      base: fb.base,
      rates: fb.rates,
      source: "fallback",
      fetchedAt: Date.parse(`${FALLBACK_RATES_DATE}T00:00:00Z`),
      warning: `Live exchange rates are unavailable. Using last-known rates from ${FALLBACK_RATES_DATE}.`,
    };
  }
}
