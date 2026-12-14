export async function register() {
  // Background jobs only run in the Node.js server runtime (not edge, not during build).
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const [{ startScheduler }, { JOBS }] = await Promise.all([import("./lib/server/scheduler"), import("./lib/server/jobs")]);
  startScheduler(JOBS);
}
