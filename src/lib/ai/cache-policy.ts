/**
 * Response cache for text/vision calls. Identical requests (same provider, model, task, system prompt, every
 * text part, every image's bytes, schema) within the task's TTL return the stored answer and make no call.
 * Pure (no I/O); the store is wired by the app (./usage-store.ts). ATELIER_AI_CACHE=0 turns it off.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import type { AiPart, AiTask } from "./types";

const DAY = 24 * 60 * 60 * 1000;

/** How long an answer stays reusable. Absent = never cached (store search: capped and meant to be fresh). */
export const CACHE_TTL_MS: Partial<Record<AiTask, number>> = {
  tagger: 30 * DAY, // same photo → same tags
  "outfit-split": 30 * DAY,
  facing: 30 * DAY,
  match: 30 * DAY, // brand → store domain, and same photo + same candidates → same ranking (searches are never cached)
  calendar: 30 * DAY, // same event lines → same occasions
  critique: 7 * DAY, // same selfie + same context
  gap: 7 * DAY, // same gaps → same copy
  packing: 7 * DAY, // same trip, capsule and forecast notes
  taste: 7 * DAY, // same feedback → same profile
  stylist: 1 * DAY, // same candidates, weather, occasion and taste → same looks (reshuffle sends an avoid list)
};

export type AiCacheStore = {
  get(key: string, now: number): unknown | undefined;
  set(key: string, task: string, value: unknown, expiresAt: number): void;
};

export function cacheEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const v = env.ATELIER_AI_CACHE?.trim().toLowerCase();
  return !(v === "0" || v === "off" || v === "false");
}

function schemaFingerprint(schema: z.ZodType | undefined): string {
  if (!schema) return "-";
  try {
    return JSON.stringify(z.toJSONSchema(schema, { unrepresentable: "any" }));
  } catch {
    return "?";
  }
}

/** Stable key for one request. Images are hashed, never stored. */
export function requestCacheKey(o: {
  kind: "object" | "text";
  provider: string;
  model: string;
  task: AiTask;
  system: string;
  parts: readonly AiPart[];
  schema?: z.ZodType;
  maxTokens?: number;
}): string {
  const h = createHash("sha256");
  const put = (s: string) => h.update(s).update("\0");
  put("ai-cache-v1");
  put(o.kind);
  put(o.provider);
  put(o.model);
  put(o.task);
  put(o.system);
  put(String(o.maxTokens ?? "-"));
  for (const p of o.parts) {
    if (p.type === "text") put(`t:${p.text}`);
    else put(`i:${p.mediaType}:${createHash("sha256").update(p.data).digest("hex")}`);
  }
  put(schemaFingerprint(o.schema));
  return h.digest("hex");
}
