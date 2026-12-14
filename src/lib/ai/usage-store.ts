import "server-only";
/**
 * App wiring for the usage meter and the response cache: both live in SQLite (`ai_usage`, `ai_cache`). Imported
 * for its side effect by ./router.ts, so every AI call made by the app is recorded. Each table is created if it
 * is missing (an older data folder that hasn't had `npm run db:push` yet), and any storage error is swallowed:
 * metering and caching never break an AI feature.
 */
import { and, eq, gte, isNull, lt, or } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { setAiUsageSink } from "./usage";
import { setAiCacheStore, setAiKeyEnvResolver } from "./engine";
import { keyEnvFor } from "./key-policy";
import { userKeys } from "./user-keys";
import { isOwner } from "@/lib/auth/users";
import { summarizeUsage, type UsageRow, type UsageSummary } from "./usage-summary";

const DDL = `
CREATE TABLE IF NOT EXISTS \`ai_usage\` (
	\`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	\`user_id\` text,
	\`provider\` text NOT NULL,
	\`task\` text NOT NULL,
	\`model\` text NOT NULL,
	\`kind\` text NOT NULL,
	\`image_size\` text,
	\`ok\` integer NOT NULL,
	\`tokens\` text,
	\`images\` integer,
	\`searches\` integer,
	\`created_at\` integer NOT NULL
);
CREATE INDEX IF NOT EXISTS \`ai_usage_created\` ON \`ai_usage\` (\`created_at\`);
CREATE TABLE IF NOT EXISTS \`ai_cache\` (
	\`key\` text PRIMARY KEY NOT NULL,
	\`task\` text NOT NULL,
	\`value\` text NOT NULL,
	\`expires_at\` integer NOT NULL
);`;

let ready = false;
function ensureTables(): boolean {
  if (ready) return true;
  try {
    (db as unknown as { $client: { exec(sql: string): void } }).$client.exec(DDL);
    ready = true;
  } catch (e) {
    console.warn("[ai usage] tables unavailable:", e instanceof Error ? e.message : e);
  }
  return ready;
}

setAiUsageSink((e) => {
  if (!ensureTables()) return;
  try {
    db.insert(schema.aiUsage)
      .values({
        userId: e.userId ?? null,
        provider: e.provider,
        task: e.task,
        model: e.model,
        kind: e.kind,
        imageSize: e.imageSize ?? null,
        ok: e.ok,
        tokens: e.tokens,
        images: e.images ?? null,
        searches: e.searches ?? null,
        createdAt: e.at,
      })
      .run();
  } catch (err) {
    console.warn("[ai usage] not recorded:", err instanceof Error ? err.message : err);
  }
});

let writes = 0;
setAiCacheStore({
  get(key, now) {
    if (!ensureTables()) return undefined;
    const row = db.select().from(schema.aiCache).where(eq(schema.aiCache.key, key)).get();
    return row && row.expiresAt > now ? row.value : undefined;
  },
  set(key, task, value, expiresAt) {
    if (!ensureTables()) return;
    db.insert(schema.aiCache).values({ key, task, value: value as never, expiresAt }).onConflictDoUpdate({ target: schema.aiCache.key, set: { task, value: value as never, expiresAt } }).run();
    // Drop expired answers now and then.
    if (++writes % 50 === 1) db.delete(schema.aiCache).where(lt(schema.aiCache.expiresAt, Date.now())).run();
  },
});

/** Start of the server-local calendar month containing `now`. */
export function startOfMonth(now: number): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

/** This month's AI calls for the usage meter: the user's own, plus background calls not tied to anyone. */
export function monthlyUsage(userId: string, now = Date.now()): UsageSummary {
  const since = startOfMonth(now);
  let rows: UsageRow[] = [];
  if (ensureTables()) {
    try {
      rows = db
        .select()
        .from(schema.aiUsage)
        .where(and(gte(schema.aiUsage.createdAt, since), or(eq(schema.aiUsage.userId, userId), isNull(schema.aiUsage.userId))))
        .all();
    } catch {
      rows = [];
    }
  }
  return summarizeUsage(rows, since);
}

// Whose keys serve each AI call: see ./key-policy.ts (owner's server keys only for the owner and never on the public
// instance; everyone else only their own saved keys; no account → no keys).
setAiKeyEnvResolver((userId) =>
  keyEnvFor({ env: process.env, userId, isOwner: !!userId && isOwner(userId), userKeys: userId ? userKeys(userId) : {} }),
);
