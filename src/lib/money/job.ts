import "server-only";
import type { Job } from "@/lib/server/scheduler";
import { getRates } from "./fx";
import { runPriceChecks } from "./prices";

/**
 * Twice-daily wishlist price check (SPEC §10). Register in src/lib/server/jobs.ts:
 *   import { priceCheckJob } from "@/lib/money/job";  …  JOBS = [priceCheckJob, …]
 * Refreshes FX first so deal budgets use current rates. Idempotent: re-running only adds price points.
 */
export const priceCheckJob: Job = {
  name: "price-check",
  everyMs: 12 * 60 * 60 * 1000,
  run: async () => {
    await getRates({ force: true }).catch(() => undefined);
    const r = await runPriceChecks();
    console.info(`[price-check] checked ${r.checked}, failed ${r.failed}, paused ${r.skipped}, deals ${r.deals}`);
  },
};
