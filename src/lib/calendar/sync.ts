import "server-only";
/**
 * Fetch + parse + upsert one iCal subscription. SSRF-safe: every hop (incl. redirects) is validated and
 * DNS-checked; responses are size- and time-limited.
 */
import { and, eq, gte, inArray, lt, notInArray } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { assertPublicHost } from "@/lib/wardrobe/url-safety";
import { parseIcs, type ParsedEvent } from "./ics";
import { inferOccasions } from "./classify";
import { normalizeIcsUrl, UnsafeUrlError } from "./url";
import { localDayBounds, shiftDate } from "./day";
import { toLocalDate } from "@/lib/stylist/rules";
import { withAiUser } from "@/lib/ai/usage";

export const SYNC_WINDOW_DAYS = 14;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const KEEP_PAST_DAYS = 120;

export class CalendarFetchError extends Error {}

async function readCapped(res: Response): Promise<string> {
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > MAX_BYTES) throw new CalendarFetchError("That calendar is too large (over 5 MB).");
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      throw new CalendarFetchError("That calendar is too large (over 5 MB).");
    }
    chunks.push(value);
  }
  return new TextDecoder("utf-8").decode(Buffer.concat(chunks));
}

/** GET an iCal URL with SSRF guards on every hop. */
export async function fetchIcs(rawUrl: string): Promise<string> {
  let url = normalizeIcsUrl(rawUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const parsed = new URL(url);
    await assertPublicHost(parsed);
    let res: Response;
    try {
      res = await fetch(parsed, {
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
        headers: { accept: "text/calendar, text/plain;q=0.8, */*;q=0.5", "user-agent": "Atelier-Calendar/1.0" },
      });
    } catch (e) {
      throw new CalendarFetchError(`Couldn't reach the calendar (${e instanceof Error ? e.message : "network error"}).`);
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) throw new CalendarFetchError("The calendar link redirected nowhere.");
      url = normalizeIcsUrl(new URL(loc, parsed).toString());
      continue;
    }
    if (res.status === 401 || res.status === 403) throw new CalendarFetchError("The calendar is private. Use the secret iCal address.");
    if (res.status === 404) throw new CalendarFetchError("The calendar link wasn't found (it may have been reset).");
    if (!res.ok) throw new CalendarFetchError(`The calendar server answered ${res.status}.`);
    return readCapped(res);
  }
  throw new CalendarFetchError("Too many redirects.");
}

/** Window used for syncing: today (local) through +14 days. */
export function syncWindow(now = Date.now()): { from: Date; to: Date } {
  const today = toLocalDate(now);
  return { from: new Date(localDayBounds(today)[0]), to: new Date(localDayBounds(shiftDate(today, SYNC_WINDOW_DAYS))[1]) };
}

function userEmail(userId: string): string[] {
  const u = db.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, userId)).get();
  return u?.email ? [u.email] : [];
}

/** Upsert parsed events for one calendar; preserves user overrides; removes vanished future instances. */
export async function storeEvents(userId: string, calendarId: string, events: ParsedEvent[], windowStart: number): Promise<number> {
  const ids = events.map((e) => e.id);
  const existing = ids.length
    ? db
        .select({ id: schema.calendarEvents.id, occasion: schema.calendarEvents.occasion })
        .from(schema.calendarEvents)
        .where(and(eq(schema.calendarEvents.userId, userId), inArray(schema.calendarEvents.id, ids)))
        .all()
    : [];
  const known = new Map(existing.filter((e) => e.occasion).map((e) => [e.id, e.occasion as string]));
  const occasions = await inferOccasions(
    events.map((e) => ({ id: e.id, title: e.title, location: e.location, allDay: e.allDay, startsAt: e.startsAt, attendeeCount: e.attendees.length })),
    known,
  );

  db.transaction((tx) => {
    for (const e of events) {
      const row = {
        id: e.id,
        userId,
        calendarId,
        title: e.title,
        location: e.location,
        startsAt: e.startsAt,
        endsAt: e.endsAt,
        allDay: e.allDay,
        attendees: e.attendees,
        occasion: occasions.get(e.id) ?? "casual",
      };
      tx.insert(schema.calendarEvents)
        .values(row)
        .onConflictDoUpdate({
          target: schema.calendarEvents.id,
          set: { title: row.title, location: row.location, startsAt: row.startsAt, endsAt: row.endsAt, allDay: row.allDay, attendees: row.attendees, occasion: row.occasion },
        })
        .run();
    }
    // Future instances no longer in the feed were cancelled/moved. Past ones stay for history & seen-by.
    const stale = and(
      eq(schema.calendarEvents.userId, userId),
      eq(schema.calendarEvents.calendarId, calendarId),
      gte(schema.calendarEvents.startsAt, windowStart),
    );
    tx.delete(schema.calendarEvents).where(ids.length ? and(stale, notInArray(schema.calendarEvents.id, ids)) : stale).run();
    tx.delete(schema.calendarEvents)
      .where(
        and(
          eq(schema.calendarEvents.userId, userId),
          eq(schema.calendarEvents.calendarId, calendarId),
          lt(schema.calendarEvents.endsAt, windowStart - KEEP_PAST_DAYS * 86_400_000),
        ),
      )
      .run();
  });
  return events.length;
}

export type SyncResult = { ok: true; events: number } | { ok: false; error: string };

export async function syncCalendar(userId: string, calendarId: string, now = Date.now()): Promise<SyncResult> {
  const cal = db
    .select()
    .from(schema.calendars)
    .where(and(eq(schema.calendars.id, calendarId), eq(schema.calendars.userId, userId)))
    .get();
  if (!cal) return { ok: false, error: "Calendar not found." };
  try {
    const text = await fetchIcs(cal.icsUrl);
    const { from, to } = syncWindow(now);
    const events = parseIcs(text, { calendarId, from, to, selfEmails: userEmail(userId) });
    const n = await storeEvents(userId, calendarId, events, from.getTime());
    db.update(schema.calendars).set({ lastSyncedAt: Date.now(), lastError: null }).where(eq(schema.calendars.id, calendarId)).run();
    return { ok: true, events: n };
  } catch (e) {
    const msg =
      e instanceof CalendarFetchError || e instanceof UnsafeUrlError || (e instanceof Error && e.name === "IcsParseError")
        ? e.message
        : "Sync failed.";
    if (!(e instanceof CalendarFetchError || e instanceof UnsafeUrlError)) console.warn("[calendar] sync failed:", e);
    db.update(schema.calendars).set({ lastError: msg.slice(0, 300) }).where(eq(schema.calendars.id, calendarId)).run();
    return { ok: false, error: msg };
  }
}

/** Sync every calendar of every user (background job). Sequential to stay gentle. */
export async function syncAllCalendars(): Promise<{ synced: number; failed: number }> {
  const cals = db.select({ id: schema.calendars.id, userId: schema.calendars.userId }).from(schema.calendars).all();
  let synced = 0;
  let failed = 0;
  for (const c of cals) {
    const r = await withAiUser(c.userId, () => syncCalendar(c.userId, c.id));
    if (r.ok) synced++;
    else failed++;
  }
  return { synced, failed };
}
