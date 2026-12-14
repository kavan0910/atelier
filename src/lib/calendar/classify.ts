import "server-only";
/**
 * Occasion inference pipeline: keyword rules → (AI batch for unknowns, when configured) → fallback.
 * Only titles, locations, times and attendee *counts* are sent to the AI provider — never names/emails.
 */
import { z } from "zod";
import { aiStatus, generateObject } from "@/lib/ai/provider";
import { OCCASION_KEYS, fallbackOccasion, inferOccasionByRules, type OccasionInput, type OccasionKey } from "./occasion";

const AI_BATCH = 40;

const CalendarAiSchema = z.object({
  results: z.array(z.object({ id: z.string(), occasion: z.enum(OCCASION_KEYS) })),
});

const SYSTEM = `You classify calendar events by the dress code they imply for a personal stylist app.
Occasion keys: office (work meetings, calls, client visits), casual (errands, brunch, everyday social),
date (romantic, dinner for two), party (birthdays, drinks, nights out), wedding (any wedding function incl.
sangeet/mehendi/haldi/reception), celebration (holidays and festivals: Christmas, Diwali, Eid, New Year's Eve), gym (sport/exercise),
travel (flights, trains, long drives), formal (black tie, galas, ceremonies), lounge (at home, rest).
Return one entry per input id. If unsure, pick the most likely everyday option.`;

export type ClassifyInput = OccasionInput & { id: string };

/** Ask the AI provider about events the rules couldn't place. Never throws; missing ids just fall back. */
export async function classifyWithAi(events: readonly ClassifyInput[]): Promise<Map<string, OccasionKey>> {
  const out = new Map<string, OccasionKey>();
  if (!events.length || !aiStatus().text) return out;
  for (let i = 0; i < events.length; i += AI_BATCH) {
    const batch = events.slice(i, i + AI_BATCH);
    const lines = batch.map((e) =>
      JSON.stringify({
        id: e.id,
        title: e.title.slice(0, 160),
        location: e.location?.slice(0, 80) || undefined,
        allDay: e.allDay || undefined,
        weekday: e.startsAt != null ? new Date(e.startsAt).toLocaleDateString("en-US", { weekday: "short" }) : undefined,
        hour: e.startsAt != null && !e.allDay ? new Date(e.startsAt).getHours() : undefined,
        people: e.attendeeCount ?? 0,
      }),
    );
    try {
      const res = await generateObject({
        task: "calendar",
        system: SYSTEM,
        cacheSystem: true,
        schemaName: "calendar_occasions",
        schema: CalendarAiSchema,
        maxTokens: 2000,
        parts: [{ type: "text", text: `Events (JSON lines):\n${lines.join("\n")}` }],
      });
      const ids = new Set(batch.map((e) => e.id));
      for (const r of res.results) if (ids.has(r.id)) out.set(r.id, r.occasion);
    } catch (e) {
      console.warn("[calendar] AI occasion classification unavailable:", e instanceof Error ? e.message : e);
      break; // don't hammer a failing provider
    }
  }
  return out;
}

/**
 * Infer occasions for many events. `known` carries previously inferred occasions by id (so re-syncs
 * don't re-ask the AI). Returns id → occasion for every input.
 */
export async function inferOccasions(
  events: readonly ClassifyInput[],
  known: ReadonlyMap<string, string> = new Map(),
): Promise<Map<string, OccasionKey>> {
  const out = new Map<string, OccasionKey>();
  const unknown: ClassifyInput[] = [];
  for (const e of events) {
    const rule = inferOccasionByRules(e);
    if (rule) out.set(e.id, rule);
    else if (known.has(e.id)) out.set(e.id, known.get(e.id) as OccasionKey);
    else unknown.push(e);
  }
  const ai = await classifyWithAi(unknown);
  for (const e of unknown) out.set(e.id, ai.get(e.id) ?? fallbackOccasion(e));
  return out;
}
