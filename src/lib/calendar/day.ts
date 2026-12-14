/** Pure day-level helpers: which events fall on a date, the day's primary occasion, attendees. */
import { OCCASIONS, normalizeOccasion, type OccasionKey } from "../stylist/rules";
import { isNoiseEvent } from "./occasion";

export type DayEvent = {
  id: string;
  calendarId: string;
  title: string;
  location: string | null;
  startsAt: number;
  endsAt: number;
  allDay: boolean;
  attendees: string[];
  /** Inferred occasion (rules/AI). */
  occasion: string | null;
  occasionOverride: string | null;
};

export type DayContext = {
  date: string;
  events: (DayEvent & { effectiveOccasion: OccasionKey })[];
  /** The occasion to dress for (null when the day has no relevant events). */
  primaryOccasion: OccasionKey | null;
  /** The event that set the primary occasion. */
  primaryEventId: string | null;
  /** Everyone you'll see today (deduped display names). */
  attendees: string[];
};

export function effectiveOccasion(e: Pick<DayEvent, "occasion" | "occasionOverride">): OccasionKey {
  return normalizeOccasion(e.occasionOverride || e.occasion || "casual");
}

/** [start, end) epoch ms of a local calendar date (server/browser local time). */
export function localDayBounds(date: string): [number, number] {
  const [y, m, d] = date.split("-").map(Number);
  return [new Date(y, m - 1, d).getTime(), new Date(y, m - 1, d + 1).getTime()];
}

export function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function overlapsDay(e: Pick<DayEvent, "startsAt" | "endsAt">, date: string): boolean {
  const [s, t] = localDayBounds(date);
  return e.startsAt < t && e.endsAt > s;
}

/** Higher = dictates the outfit. Formality target, with travel/gym/lounge never outranking a real occasion. */
function weight(o: OccasionKey): number {
  return OCCASIONS[o].target;
}

export function buildDayContext(date: string, all: readonly DayEvent[]): DayContext {
  const events = all
    .filter((e) => overlapsDay(e, date))
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.startsAt - b.startsAt)
    .map((e) => ({ ...e, effectiveOccasion: effectiveOccasion(e) }));
  let primary: (typeof events)[number] | null = null;
  for (const e of events) {
    if (isNoiseEvent(e.title) && !e.occasionOverride) continue;
    if (!primary) primary = e;
    else {
      const dw = weight(e.effectiveOccasion) - weight(primary.effectiveOccasion);
      // Ties go to the event with more people in it (it's the one you'll be seen at).
      if (dw > 0 || (dw === 0 && e.attendees.length > primary.attendees.length)) primary = e;
    }
  }
  const seen = new Set<string>();
  const attendees: string[] = [];
  for (const e of events) {
    for (const a of e.attendees) {
      const k = a.trim().toLowerCase();
      if (k && !seen.has(k)) {
        seen.add(k);
        attendees.push(a);
      }
    }
  }
  return { date, events, primaryOccasion: primary?.effectiveOccasion ?? null, primaryEventId: primary?.id ?? null, attendees };
}
