/** Tiny in-memory fixed-window rate limiter (single-process app). */
export type RateLimitResult = { ok: true } | { ok: false; retryAfterMs: number };

export class RateLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();
  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  check(key: string, now = Date.now()): RateLimitResult {
    const e = this.hits.get(key);
    if (e && e.resetAt > now && e.count >= this.max) return { ok: false, retryAfterMs: e.resetAt - now };
    return { ok: true };
  }

  /** Record a (failed) attempt. */
  hit(key: string, now = Date.now()): void {
    const e = this.hits.get(key);
    if (!e || e.resetAt <= now) this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
    else e.count++;
    if (this.hits.size > 10_000) this.sweep(now);
  }

  reset(key: string): void {
    this.hits.delete(key);
  }

  private sweep(now: number) {
    for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
  }
}

const g = globalThis as unknown as { __atelierLoginLimiter?: RateLimiter };
/** 8 failed attempts per 15 minutes per key (IP and account are checked separately). */
export const loginLimiter = (g.__atelierLoginLimiter ??= new RateLimiter(8, 15 * 60 * 1000));
