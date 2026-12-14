import "server-only";
/**
 * Feedback & learning (SPEC §8.3): thumbs up/down (+reason), skip, "Wore it".
 * Updates pair scores for every pair in the look, logs wears, and periodically asks the AI
 * to rewrite the prose taste profile.
 */
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { markWorn } from "@/lib/wardrobe/queries";
import { aiStatus, generateText } from "@/lib/ai/provider";
import { aiPrefs } from "@/lib/ai/preferences";
import { OUTPUT_COPY_RULE, plainCopy } from "@/lib/copy";
import { pairDeltas, type FeedbackKind } from "./pairs";
import { getLook } from "./compose";

export type { FeedbackKind };

/** Rewrite the taste profile after every Nth feedback event. */
export const TASTE_REFRESH_EVERY = 5;

export class LookNotFoundError extends Error {}

function newId(prefix: string): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export type FeedbackInput = { lookId: string; kind: FeedbackKind; reason?: string | null; date?: string };
export type FeedbackResult = { feedbackId: string; tasteRefreshDue: boolean; wornItemIds?: string[] };

export function recordFeedback(userId: string, input: FeedbackInput): FeedbackResult {
  const look = getLook(userId, input.lookId);
  if (!look) throw new LookNotFoundError("Look not found");

  // Only learn from items that still belong to this user.
  const owned = look.itemIds.length
    ? db
        .select({ id: schema.items.id })
        .from(schema.items)
        .where(and(eq(schema.items.userId, userId), inArray(schema.items.id, look.itemIds)))
        .all()
        .map((r) => r.id)
    : [];

  const feedbackId = newId("fb");
  const reason = input.reason?.trim().slice(0, 500) || null;
  db.transaction((tx) => {
    tx.insert(schema.feedback).values({ id: feedbackId, userId, lookId: look.id, kind: input.kind, reason }).run();
    for (const { a, b, delta } of pairDeltas(owned, input.kind)) {
      tx.insert(schema.pairScores)
        .values({ userId, a, b, score: delta })
        .onConflictDoUpdate({
          target: [schema.pairScores.userId, schema.pairScores.a, schema.pairScores.b],
          set: { score: sql`${schema.pairScores.score} + ${delta}` },
        })
        .run();
    }
    if (input.kind === "wore") {
      tx.insert(schema.wears)
        .values({
          id: newId("wear"),
          userId,
          lookId: look.id,
          itemIds: owned,
          occasion: look.context.occasion,
          wornOn: input.date ?? look.context.date,
        })
        .run();
    }
  });
  if (input.kind === "wore") markWorn(userId, owned, input.date ?? look.context.date);

  const total = db.select({ n: count() }).from(schema.feedback).where(eq(schema.feedback.userId, userId)).get()?.n ?? 0;
  return {
    feedbackId,
    tasteRefreshDue: aiStatus({ text: aiPrefs(userId).text }).text !== null && total > 0 && total % TASTE_REFRESH_EVERY === 0,
    wornItemIds: input.kind === "wore" ? owned : undefined,
  };
}

const TASTE_SYSTEM = `You maintain a short taste profile for a personal stylist app. Given the previous profile and recent outfit feedback, rewrite the profile.
Rules: at most 120 words of plain prose, third person ("Prefers…", "Avoids…"), neutral and specific (colours, silhouettes, formality, fabrics, pairings, and Western vs Indian wear only if the feedback mentions Indian pieces).
Keep durable observations from the previous profile unless the new feedback contradicts them. Do not mention item ids, dates or counts. Output only the profile text.
${OUTPUT_COPY_RULE}`;

/** Ask the AI to rewrite `profiles.tasteProfile` from recent feedback. Returns false when skipped. */
export async function refreshTasteProfile(userId: string): Promise<boolean> {
  const prefer = aiPrefs(userId).text;
  if (aiStatus({ text: prefer }).text === null) return false;
  const recent = db
    .select({ kind: schema.feedback.kind, reason: schema.feedback.reason, itemIds: schema.looks.itemIds, occasion: schema.looks.context })
    .from(schema.feedback)
    .innerJoin(schema.looks, eq(schema.looks.id, schema.feedback.lookId))
    .where(eq(schema.feedback.userId, userId))
    .orderBy(desc(schema.feedback.createdAt))
    .limit(25)
    .all();
  if (!recent.length) return false;

  const ids = [...new Set(recent.flatMap((r) => r.itemIds))];
  const items = db
    .select({ id: schema.items.id, name: schema.items.name, category: schema.items.category, colors: schema.items.colors, formality: schema.items.formality })
    .from(schema.items)
    .where(and(eq(schema.items.userId, userId), inArray(schema.items.id, ids)))
    .all();
  const label = new Map(items.map((i) => [i.id, `${i.colors[0]?.name ?? ""} ${i.name || i.category}`.trim()]));
  const verbs = { up: "liked", down: "disliked", skip: "skipped", wore: "wore" } as const;
  const lines = recent.map(
    (r) =>
      `- ${verbs[r.kind]} for ${r.occasion.occasion}: ${r.itemIds.map((id) => label.get(id) ?? "a removed item").join(" + ")}${r.reason ? ` (reason: ${r.reason})` : ""}`,
  );
  const prev = db.select({ t: schema.profiles.tasteProfile }).from(schema.profiles).where(eq(schema.profiles.userId, userId)).get()?.t ?? "";

  try {
    const text = (
      await generateText({
        task: "taste",
        system: TASTE_SYSTEM,
        maxTokens: 4000,
        prefer,
        parts: [{ type: "text", text: `Previous profile:\n${prev || "(none yet)"}\n\nRecent feedback (newest first):\n${lines.join("\n")}` }],
      })
    ).trim();
    if (!text) return false;
    const profile = plainCopy(text);
    db.update(schema.profiles)
      .set({ tasteProfile: profile.slice(0, 1200), updatedAt: Date.now() })
      .where(eq(schema.profiles.userId, userId))
      .run();
    return true;
  } catch (e) {
    // Refusals, empty answers and request failures all just skip this refresh.
    console.warn("[stylist] taste profile refresh failed:", e instanceof Error ? e.message : e);
    return false;
  }
}
