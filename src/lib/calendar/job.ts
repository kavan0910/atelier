import "server-only";
import type { Job } from "@/lib/server/scheduler";
import { syncAllCalendars } from "./sync";

/** Background iCal sync every 3 hours. Register in src/lib/server/jobs.ts. */
export const calendarSyncJob: Job = {
  name: "calendar-sync",
  everyMs: 3 * 60 * 60 * 1000,
  run: async () => {
    const r = await syncAllCalendars();
    if (r.failed) console.warn(`[calendar-sync] ${r.synced} synced, ${r.failed} failed`);
  },
};
