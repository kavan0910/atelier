import "server-only";
import type { Job } from "./scheduler";
import { calendarSyncJob } from "@/lib/calendar/job";
import { morningJob } from "@/lib/notify/morning-job";
import { priceCheckJob } from "@/lib/money/job";
import { storePicksJob } from "@/lib/stores/job";

/**
 * All background jobs. Each workstream appends its jobs here (one import + one entry each).
 * Keep jobs idempotent: they may run late (Mac asleep) or be retried.
 */
export const JOBS: Job[] = [
  calendarSyncJob, // every 3h: refresh iCal subscriptions + infer occasions
  morningJob, // every 5 min: send each user's morning look once per local day
  priceCheckJob, // every 12h: FX refresh + wishlist price checks -> deal alerts
  storePicksJob, // every 12h: search the owner's stores for picks (AI-capped)
];
