/**
 * iCal (ICS) parsing with node-ical: recurring events expanded inside a window, timezones resolved to
 * absolute instants, all-day events kept as local days, attendees reduced to display names.
 * Pure (no network, no DB) so tests can feed inline fixtures.
 */
import ical, { type Attendee, type CalendarResponse, type EventInstance, type Organizer, type VEvent } from "node-ical";

export type ParsedEvent = {
  /** `${calendarId}:${uid}:${startMs}` — stable per instance. */
  id: string;
  uid: string;
  title: string;
  location: string | null;
  startsAt: number;
  endsAt: number;
  allDay: boolean;
  /** Display names of the other people on the invite (organizer included, you excluded). */
  attendees: string[];
};

export type ParseOptions = {
  calendarId: string;
  from: Date;
  to: Date;
  /** The user's own email addresses — never listed as attendees. */
  selfEmails?: string[];
};

const MAX_EVENTS = 2000;
const MAX_ATTENDEES = 50;

function val(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "object" && "val" in (v as Record<string, unknown>)) return String((v as { val: unknown }).val ?? "");
  return String(v);
}

function params(v: unknown): Record<string, string> {
  if (v && typeof v === "object" && "params" in (v as Record<string, unknown>)) {
    return ((v as { params?: Record<string, string> }).params ?? {}) as Record<string, string>;
  }
  return {};
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** "john.doe_smith@x.com" → "John Doe Smith". */
export function nameFromEmail(email: string): string {
  const local = email.split("@")[0] ?? email;
  return local
    .replace(/\+.*$/, "")
    .split(/[._\-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

/** Display name for an ATTENDEE/ORGANIZER value, or null for rooms/resources/yourself. */
export function attendeeName(a: Attendee | Organizer | undefined, selfEmails: ReadonlySet<string> = new Set()): string | null {
  if (!a) return null;
  const p = params(a);
  const cutype = (p.CUTYPE ?? "").toUpperCase();
  if (cutype === "ROOM" || cutype === "RESOURCE") return null;
  const email = val(a).replace(/^mailto:/i, "").trim().toLowerCase();
  if (email && selfEmails.has(email)) return null;
  if (/resource\.calendar\.google\.com$|group\.calendar\.google\.com$/.test(email)) return null;
  const cn = (p.CN ?? "").replace(/^"|"$/g, "").trim();
  if (cn && !EMAIL_RE.test(cn)) return cn.slice(0, 80);
  if (EMAIL_RE.test(email)) return nameFromEmail(email).slice(0, 80) || null;
  return null;
}

function attendeesOf(ev: VEvent, self: ReadonlySet<string>): string[] {
  const list = ev.attendee == null ? [] : Array.isArray(ev.attendee) ? ev.attendee : [ev.attendee];
  const names = [attendeeName(ev.organizer, self), ...list.map((a) => attendeeName(a, self))];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const n of names) {
    if (!n) continue;
    const k = n.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(n);
    if (out.length >= MAX_ATTENDEES) break;
  }
  return out;
}

const DAY_MS = 86_400_000;

function toInstance(inst: EventInstance, opts: ParseOptions, self: ReadonlySet<string>): ParsedEvent | null {
  const ev = inst.event;
  if (ev.status === "CANCELLED") return null;
  const start = inst.start instanceof Date ? inst.start.getTime() : NaN;
  if (!Number.isFinite(start)) return null;
  let end = inst.end instanceof Date ? inst.end.getTime() : NaN;
  if (!Number.isFinite(end) || end < start) end = inst.isFullDay ? start + DAY_MS : start + 60 * 60_000;
  const title = (val(inst.summary) || val(ev.summary) || "Untitled").replace(/\s+/g, " ").trim().slice(0, 300);
  const location = val(ev.location).replace(/\s+/g, " ").trim().slice(0, 300) || null;
  return {
    id: `${opts.calendarId}:${ev.uid}:${start}`,
    uid: ev.uid,
    title,
    location,
    startsAt: start,
    endsAt: end,
    allDay: inst.isFullDay,
    attendees: attendeesOf(ev, self),
  };
}

export function parseCalendarData(data: CalendarResponse, opts: ParseOptions): ParsedEvent[] {
  const self = new Set((opts.selfEmails ?? []).map((e) => e.trim().toLowerCase()));
  const out = new Map<string, ParsedEvent>();
  for (const comp of Object.values(data)) {
    if (!comp || typeof comp !== "object" || (comp as { type?: string }).type !== "VEVENT") continue;
    const ev = comp as VEvent;
    if (!ev.uid || !(ev.start instanceof Date)) continue;
    let instances: EventInstance[];
    try {
      instances = ical.expandRecurringEvent(ev, { from: opts.from, to: opts.to, expandOngoing: true, maxIterations: 5000 });
    } catch {
      continue; // a pathological RRULE shouldn't sink the whole calendar
    }
    for (const inst of instances) {
      const p = toInstance(inst, opts, self);
      if (!p || p.endsAt <= opts.from.getTime() || p.startsAt > opts.to.getTime()) continue;
      out.set(p.id, p);
      if (out.size >= MAX_EVENTS) break;
    }
  }
  return [...out.values()].sort((a, b) => a.startsAt - b.startsAt || a.title.localeCompare(b.title));
}

export class IcsParseError extends Error {}

/** Parse ICS text and return event instances overlapping [from, to]. */
export function parseIcs(text: string, opts: ParseOptions): ParsedEvent[] {
  if (!/BEGIN:VCALENDAR/i.test(text)) throw new IcsParseError("That link didn't return an iCal calendar.");
  let data: CalendarResponse;
  try {
    data = ical.sync.parseICS(text);
  } catch (e) {
    throw new IcsParseError(`Couldn't read the calendar: ${e instanceof Error ? e.message : "parse error"}`);
  }
  return parseCalendarData(data, opts);
}
