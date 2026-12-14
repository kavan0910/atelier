import "server-only";
/**
 * Calendar service (Phase 3 — SPEC §9). User-scoped; get the user from requireUser().
 *
 *  - calendars: add/remove/sync private iCal subscriptions
 *  - events: agenda with inferred occasions + user overrides
 *  - getDayContext(userId, date) → { events, primaryOccasion, attendees } for Today
 *  - recordWearContext(userId, …) → stamps a "Wore it" wear with the event's attendees (seen-by memory)
 */
import { and, asc, desc, eq, gte, lt } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { canonicalOccasion } from "./occasion";
import { buildDayContext, localDayBounds, shiftDate, effectiveOccasion, type DayContext, type DayEvent } from "./day";
import { maskIcsUrl, normalizeIcsUrl } from "./url";
import { syncCalendar, SYNC_WINDOW_DAYS, type SyncResult } from "./sync";
import { normalizeOccasion } from "@/lib/stylist/rules";

export type { DayContext, DayEvent };
export { syncCalendar, SYNC_WINDOW_DAYS };
export { effectiveOccasion };

export const MAX_CALENDARS = 10;

export type CalendarDTO = {
  id: string;
  label: string;
  url: string; // masked — the secret token never goes back to the browser
  lastSyncedAt: number | null;
  lastError: string | null;
  createdAt: number;
};

function newId(prefix: string): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export class CalendarError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function listCalendars(userId: string): CalendarDTO[] {
  return db
    .select()
    .from(schema.calendars)
    .where(eq(schema.calendars.userId, userId))
    .orderBy(asc(schema.calendars.createdAt))
    .all()
    .map((c) => ({ id: c.id, label: c.label, url: maskIcsUrl(c.icsUrl), lastSyncedAt: c.lastSyncedAt, lastError: c.lastError, createdAt: c.createdAt }));
}

/** Validate + store a subscription, then sync it right away. Throws CalendarError (400) on a bad link. */
export async function addCalendar(userId: string, input: { label?: string; url: string }): Promise<{ calendar: CalendarDTO; sync: SyncResult }> {
  let url: string;
  try {
    url = normalizeIcsUrl(input.url);
  } catch (e) {
    throw new CalendarError(400, e instanceof Error ? e.message : "Invalid link.");
  }
  const existing = db.select().from(schema.calendars).where(eq(schema.calendars.userId, userId)).all();
  if (existing.some((c) => c.icsUrl === url)) throw new CalendarError(409, "That calendar is already connected.");
  if (existing.length >= MAX_CALENDARS) throw new CalendarError(400, `You can connect up to ${MAX_CALENDARS} calendars.`);
  const host = new URL(url).hostname;
  const label =
    input.label?.trim().slice(0, 60) ||
    (/google/.test(host) ? "Google Calendar" : /outlook|office|live/.test(host) ? "Outlook" : /icloud/.test(host) ? "iCloud" : "Calendar");
  const id = newId("cal");
  db.insert(schema.calendars).values({ id, userId, label, icsUrl: url }).run();
  const sync = await syncCalendar(userId, id);
  return { calendar: listCalendars(userId).find((c) => c.id === id)!, sync };
}

export function removeCalendar(userId: string, calendarId: string): boolean {
  // calendar_events cascade on delete.
  const r = db.delete(schema.calendars).where(and(eq(schema.calendars.id, calendarId), eq(schema.calendars.userId, userId))).run();
  return r.changes > 0;
}

export function renameCalendar(userId: string, calendarId: string, label: string): boolean {
  const r = db
    .update(schema.calendars)
    .set({ label: label.trim().slice(0, 60) || "Calendar" })
    .where(and(eq(schema.calendars.id, calendarId), eq(schema.calendars.userId, userId)))
    .run();
  return r.changes > 0;
}

function toDayEvent(r: typeof schema.calendarEvents.$inferSelect): DayEvent {
  return {
    id: r.id,
    calendarId: r.calendarId,
    title: r.title,
    location: r.location,
    startsAt: r.startsAt,
    endsAt: r.endsAt,
    allDay: r.allDay,
    attendees: r.attendees ?? [],
    occasion: r.occasion,
    occasionOverride: r.occasionOverride,
  };
}

/** Events overlapping [fromMs, toMs). Includes multi-day events that started before fromMs (up to 30 days). */
export function listEvents(userId: string, fromMs: number, toMs: number): DayEvent[] {
  return db
    .select()
    .from(schema.calendarEvents)
    .where(
      and(
        eq(schema.calendarEvents.userId, userId),
        gte(schema.calendarEvents.startsAt, fromMs - 30 * 86_400_000),
        lt(schema.calendarEvents.startsAt, toMs),
      ),
    )
    .orderBy(asc(schema.calendarEvents.startsAt))
    .all()
    .filter((r) => r.endsAt > fromMs)
    .map(toDayEvent);
}

export function getEvent(userId: string, eventId: string): DayEvent | null {
  const r = db
    .select()
    .from(schema.calendarEvents)
    .where(and(eq(schema.calendarEvents.userId, userId), eq(schema.calendarEvents.id, eventId)))
    .get();
  return r ? toDayEvent(r) : null;
}

/** Set (or clear with null) the user's occasion for an event. */
export function setOccasionOverride(userId: string, eventId: string, occasion: string | null): DayEvent | null {
  const canonical = occasion == null ? null : canonicalOccasion(occasion);
  if (occasion != null && !canonical) throw new CalendarError(400, "Unknown occasion.");
  const r = db
    .update(schema.calendarEvents)
    .set({ occasionOverride: canonical })
    .where(and(eq(schema.calendarEvents.userId, userId), eq(schema.calendarEvents.id, eventId)))
    .run();
  return r.changes ? getEvent(userId, eventId) : null;
}

/** Today screen: events on `date` (local YYYY-MM-DD), the occasion to dress for, and who you'll see. */
export function getDayContext(userId: string, date: string): DayContext {
  const [s, t] = localDayBounds(date);
  return buildDayContext(date, listEvents(userId, s, t));
}

/** Agenda: one DayContext per day from `from` for `days` days. */
export function getAgenda(userId: string, from: string, days = SYNC_WINDOW_DAYS): DayContext[] {
  const [s] = localDayBounds(from);
  const [, t] = localDayBounds(shiftDate(from, days - 1));
  const events = listEvents(userId, s, t);
  return Array.from({ length: days }, (_, i) => buildDayContext(shiftDate(from, i), events));
}

/**
 * Stamp a "Wore it" wear with seen-by context. Call right after recordFeedback(kind: "wore").
 *  - `calendarEventId` given → that event's attendees.
 *  - otherwise auto-match: events on the wear's date whose occasion matches the look's occasion
 *    (or, failing that, the day's primary event).
 * Returns the attendees recorded (empty when nothing matched — the wear is left untouched).
 */
export function recordWearContext(
  userId: string,
  input: { lookId: string; calendarEventId?: string | null; attendees?: string[] },
): { wearId: string | null; calendarEventId: string | null; attendees: string[] } {
  const wear = db
    .select()
    .from(schema.wears)
    .where(and(eq(schema.wears.userId, userId), eq(schema.wears.lookId, input.lookId)))
    .orderBy(desc(schema.wears.createdAt))
    .get();
  if (!wear) return { wearId: null, calendarEventId: null, attendees: [] };

  let eventId: string | null = null;
  let attendees: string[] = [];
  if (input.calendarEventId) {
    const ev = getEvent(userId, input.calendarEventId);
    if (ev) {
      eventId = ev.id;
      attendees = ev.attendees;
    }
  } else {
    const day = getDayContext(userId, wear.wornOn);
    const occ = wear.occasion ? normalizeOccasion(wear.occasion) : null;
    const matching = day.events.filter((e) => occ && e.effectiveOccasion === occ && e.attendees.length);
    const chosen = matching.length ? matching : day.events.filter((e) => e.id === day.primaryEventId);
    eventId = chosen[0]?.id ?? null;
    const seen = new Set<string>();
    for (const e of chosen) {
      for (const a of e.attendees) {
        if (seen.has(a.toLowerCase())) continue;
        seen.add(a.toLowerCase());
        attendees.push(a);
      }
    }
  }
  for (const a of input.attendees ?? []) if (!attendees.some((x) => x.toLowerCase() === a.toLowerCase())) attendees.push(a.slice(0, 80));
  if (!eventId && !attendees.length) return { wearId: wear.id, calendarEventId: null, attendees: [] };
  db.update(schema.wears)
    .set({ attendees: attendees.slice(0, 50), calendarEventId: eventId })
    .where(eq(schema.wears.id, wear.id))
    .run();
  return { wearId: wear.id, calendarEventId: eventId, attendees };
}
