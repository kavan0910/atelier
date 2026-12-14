import "server-only";
/**
 * "Plan an outfit" for a calendar event + outfit history for the Plan screen.
 * A planned look is stored as a copy of the chosen look in batch `plan:<eventId>` (no schema change).
 */
import { and, desc, eq, inArray, like } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { generateLooks, toItemDTO } from "@/lib/stylist/compose";
import { recordFeedback } from "@/lib/stylist/taste";
import type { LookDTO, LooksBatchDTO, LookItemDTO } from "@/lib/stylist/dto";
import { getItems } from "@/lib/wardrobe/queries";
import { toLocalDate } from "@/lib/stylist/rules";
import { getWeather, snapshotForDate, type WeatherSnapshot } from "@/lib/weather";
import type { RecommendationContext } from "@/lib/db/schema";
import { CalendarError, getEvent, recordWearContext } from "./index";
import { effectiveOccasion, shiftDate } from "./day";

const PLAN_PREFIX = "plan:";

function newId(prefix: string): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function homeCity(userId: string) {
  return db.select({ settings: schema.profiles.settings }).from(schema.profiles).where(eq(schema.profiles.userId, userId)).get()?.settings?.homeCity;
}

/** Forecast snapshot for a date at the user's home city (only within the forecast window). */
export async function homeWeatherFor(userId: string, date: string): Promise<{ location?: RecommendationContext["location"]; weather?: WeatherSnapshot }> {
  const home = homeCity(userId);
  if (!home) return {};
  try {
    const report = await getWeather(home.lat, home.lon, home.name);
    if (date !== report.today && !report.daily.some((d) => d.date === date)) return { location: home };
    return { location: home, weather: snapshotForDate(report, date) };
  } catch {
    return { location: home };
  }
}

/** Generate three looks for an event's date, occasion and attendees (seen-by applies). */
export async function generateLooksForEvent(userId: string, eventId: string, opts: { excludeBatchId?: string } = {}): Promise<LooksBatchDTO> {
  const ev = getEvent(userId, eventId);
  if (!ev) throw new CalendarError(404, "Event not found.");
  const date = toLocalDate(ev.allDay ? ev.startsAt + 12 * 3_600_000 : ev.startsAt);
  const { location, weather } = await homeWeatherFor(userId, date);
  return generateLooks(userId, {
    date,
    occasion: effectiveOccasion(ev),
    location,
    weather,
    attendees: ev.attendees,
    excludeBatchId: opts.excludeBatchId,
  });
}

function hydrateLooks(userId: string, rows: (typeof schema.looks.$inferSelect)[]): Map<string, LookDTO> {
  const ids = [...new Set(rows.flatMap((r) => r.itemIds))];
  const byId = new Map(getItems(userId, ids).map((i) => [i.id, i]));
  return new Map(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        tier: r.tier,
        reason: r.reason,
        itemIds: r.itemIds,
        items: r.itemIds.map((id) => byId.get(id)).filter((i) => !!i).map((i) => toItemDTO(i!)),
      },
    ]),
  );
}

/** Save `lookId` as the plan for an event (replaces any previous plan). Returns the planned look. */
export function planLookForEvent(userId: string, eventId: string, lookId: string): LookDTO {
  const ev = getEvent(userId, eventId);
  if (!ev) throw new CalendarError(404, "Event not found.");
  const look = db.select().from(schema.looks).where(and(eq(schema.looks.userId, userId), eq(schema.looks.id, lookId))).get();
  if (!look) throw new CalendarError(404, "Look not found.");
  const batchId = `${PLAN_PREFIX}${eventId}`;
  const row = { ...look, id: newId("look"), batchId, createdAt: Date.now() };
  db.transaction((tx) => {
    tx.delete(schema.looks).where(and(eq(schema.looks.userId, userId), eq(schema.looks.batchId, batchId))).run();
    tx.insert(schema.looks).values(row).run();
  });
  return hydrateLooks(userId, [row]).get(row.id)!;
}

export function clearPlan(userId: string, eventId: string): void {
  db.delete(schema.looks).where(and(eq(schema.looks.userId, userId), eq(schema.looks.batchId, `${PLAN_PREFIX}${eventId}`))).run();
}

/** eventId → planned look, for the given events. */
export function getPlannedLooks(userId: string, eventIds: string[]): Record<string, LookDTO> {
  if (!eventIds.length) return {};
  const rows = db
    .select()
    .from(schema.looks)
    .where(and(eq(schema.looks.userId, userId), inArray(schema.looks.batchId, eventIds.map((id) => `${PLAN_PREFIX}${id}`))))
    .all();
  const dto = hydrateLooks(userId, rows);
  const out: Record<string, LookDTO> = {};
  for (const r of rows) out[r.batchId.slice(PLAN_PREFIX.length)] = dto.get(r.id)!;
  return out;
}

/** Count of planned looks (used for empty states). */
export function plannedCount(userId: string): number {
  return db.select({ id: schema.looks.id }).from(schema.looks).where(and(eq(schema.looks.userId, userId), like(schema.looks.batchId, `${PLAN_PREFIX}%`))).all().length;
}

/** "Wore it" from the Plan screen: logs the wear (feedback) and stamps the event's attendees. */
export function woreForEvent(userId: string, eventId: string, lookId?: string): { attendees: string[]; lookId: string } {
  const ev = getEvent(userId, eventId);
  if (!ev) throw new CalendarError(404, "Event not found.");
  const id = lookId ?? getPlannedLooks(userId, [eventId])[eventId]?.id;
  if (!id) throw new CalendarError(400, "Plan a look for this event first.");
  recordFeedback(userId, { lookId: id, kind: "wore", date: toLocalDate(ev.allDay ? ev.startsAt + 12 * 3_600_000 : ev.startsAt) });
  const r = recordWearContext(userId, { lookId: id, calendarEventId: eventId });
  return { attendees: r.attendees, lookId: id };
}

export type WearHistoryEntry = {
  id: string;
  wornOn: string;
  occasion: string | null;
  attendees: string[];
  eventTitle: string | null;
  items: LookItemDTO[];
};

/** Outfit history (newest first) for the timeline, with seen-by attendees. */
export function wearHistory(userId: string, days = 90, today = toLocalDate(Date.now())): WearHistoryEntry[] {
  const since = shiftDate(today, -days);
  const rows = db
    .select()
    .from(schema.wears)
    .where(eq(schema.wears.userId, userId))
    .orderBy(desc(schema.wears.wornOn), desc(schema.wears.createdAt))
    .limit(120)
    .all()
    .filter((w) => w.wornOn >= since);
  const items = new Map(getItems(userId, [...new Set(rows.flatMap((r) => r.itemIds))]).map((i) => [i.id, i]));
  const evIds = [...new Set(rows.map((r) => r.calendarEventId).filter((x): x is string => !!x))];
  const titles = new Map(
    evIds.length
      ? db
          .select({ id: schema.calendarEvents.id, title: schema.calendarEvents.title })
          .from(schema.calendarEvents)
          .where(and(eq(schema.calendarEvents.userId, userId), inArray(schema.calendarEvents.id, evIds)))
          .all()
          .map((e) => [e.id, e.title])
      : [],
  );
  return rows.map((w) => ({
    id: w.id,
    wornOn: w.wornOn,
    occasion: w.occasion,
    attendees: w.attendees ?? [],
    eventTitle: w.calendarEventId ? titles.get(w.calendarEventId) ?? null : null,
    items: w.itemIds.map((id) => items.get(id)).filter((i) => !!i).map((i) => toItemDTO(i!)),
  }));
}
