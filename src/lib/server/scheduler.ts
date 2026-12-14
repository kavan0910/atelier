import "server-only";
import { db, schema } from "@/lib/db/client";
import { eq } from "drizzle-orm";

/**
 * Tiny in-process scheduler for background jobs (price checks, calendar sync, morning push).
 * Started once from src/instrumentation.ts when the Node server boots. Jobs are idempotent and
 * catch up after the Mac sleeps: each tick runs any job whose interval has elapsed since lastRunAt.
 *
 * Register jobs in src/lib/server/jobs.ts (each workstream adds its own entry there).
 */
export type Job = {
  name: string;
  /** Minimum ms between runs. */
  everyMs: number;
  run: () => Promise<void>;
};

const TICK_MS = 60_000;
const g = globalThis as unknown as { __atelierScheduler?: { started: boolean; running: Set<string> } };

export async function runJobIfDue(job: Job, now = Date.now()): Promise<"ran" | "skipped" | "failed"> {
  const state = (g.__atelierScheduler ??= { started: false, running: new Set() });
  if (state.running.has(job.name)) return "skipped";
  const row = db.select().from(schema.jobRuns).where(eq(schema.jobRuns.name, job.name)).get();
  if (row?.lastRunAt && now - row.lastRunAt < job.everyMs) return "skipped";
  state.running.add(job.name);
  try {
    await job.run();
    db.insert(schema.jobRuns).values({ name: job.name, lastRunAt: now, lastStatus: "ok", lastError: null })
      .onConflictDoUpdate({ target: schema.jobRuns.name, set: { lastRunAt: now, lastStatus: "ok", lastError: null } }).run();
    return "ran";
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    db.insert(schema.jobRuns).values({ name: job.name, lastRunAt: now, lastStatus: "error", lastError: msg.slice(0, 500) })
      .onConflictDoUpdate({ target: schema.jobRuns.name, set: { lastRunAt: now, lastStatus: "error", lastError: msg.slice(0, 500) } }).run();
    console.error(`[scheduler] ${job.name} failed:`, msg);
    return "failed";
  } finally {
    state.running.delete(job.name);
  }
}

export function startScheduler(jobs: Job[]) {
  const state = (g.__atelierScheduler ??= { started: false, running: new Set() });
  if (state.started || process.env.ATELIER_DISABLE_SCHEDULER === "1") return;
  state.started = true;
  const tick = () => { for (const j of jobs) void runJobIfDue(j); };
  setTimeout(tick, 10_000); // let the server finish booting
  setInterval(tick, TICK_MS).unref?.();
}
