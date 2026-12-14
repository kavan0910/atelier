import "server-only";
import type { Job } from "@/lib/server/scheduler";
import { refreshAllUsers } from "./service";

/**
 * Twice-daily store picks refresh. Each store is re-searched at most every ~11 hours and only within the
 * per-refresh / per-day AI caps (src/lib/stores/caps.ts). Skips quietly without an AI key. Disabled with the rest
 * of the scheduler by ATELIER_DISABLE_SCHEDULER=1.
 */
export const storePicksJob: Job = {
  name: "store-picks",
  everyMs: 12 * 60 * 60 * 1000,
  run: async () => {
    const r = await refreshAllUsers();
    if (r.stores) console.info(`[store-picks] refreshed ${r.stores} stores for ${r.users} users`);
  },
};
