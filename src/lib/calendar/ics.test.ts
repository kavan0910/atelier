import { describe, expect, it } from "vitest";
import { attendeeName, nameFromEmail, parseIcs } from "./ics";
import { normalizeIcsUrl, maskIcsUrl } from "./url";

const TZ = `BEGIN:VTIMEZONE
TZID:America/Toronto
BEGIN:STANDARD
DTSTART:19701101T020000
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
TZOFFSETFROM:-0400
TZOFFSETTO:-0500
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:19700308T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU
TZOFFSETFROM:-0500
TZOFFSETTO:-0400
END:DAYLIGHT
END:VTIMEZONE`;

const ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//test//EN
${TZ}
BEGIN:VEVENT
UID:standup-1
DTSTAMP:20261101T000000Z
DTSTART;TZID=America/Toronto:20261102T093000
DTEND;TZID=America/Toronto:20261102T094500
RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR
EXDATE;TZID=America/Toronto:20261130T093000
SUMMARY:Team standup
ORGANIZER;CN=Boss Lady:mailto:boss@example.com
ATTENDEE;CN=Priya Shah:mailto:priya@example.com
ATTENDEE:mailto:john.doe@example.com
ATTENDEE;CN=Me:mailto:me@example.com
ATTENDEE;CUTYPE=ROOM;CN=Room 4:mailto:room4@example.com
END:VEVENT
BEGIN:VEVENT
UID:standup-1
DTSTAMP:20261101T000000Z
RECURRENCE-ID;TZID=America/Toronto:20261202T093000
DTSTART;TZID=America/Toronto:20261202T110000
DTEND;TZID=America/Toronto:20261202T111500
SUMMARY:Team standup (moved)
END:VEVENT
BEGIN:VEVENT
UID:sangeet-1
DTSTAMP:20261101T000000Z
DTSTART;VALUE=DATE:20261205
DTEND;VALUE=DATE:20261206
SUMMARY:Riya's Sangeet
LOCATION:Taj Lands End\\, Mumbai
END:VEVENT
BEGIN:VEVENT
UID:utc-1
DTSTAMP:20261101T000000Z
DTSTART:20261203T183000Z
DTEND:20261203T203000Z
SUMMARY:Dinner with Sam
STATUS:CONFIRMED
END:VEVENT
BEGIN:VEVENT
UID:cancelled-1
DTSTAMP:20261101T000000Z
DTSTART:20261204T183000Z
DTEND:20261204T203000Z
SUMMARY:Cancelled thing
STATUS:CANCELLED
END:VEVENT
BEGIN:VEVENT
UID:old-1
DTSTAMP:20261101T000000Z
DTSTART:20250101T100000Z
DTEND:20250101T110000Z
SUMMARY:Long ago
END:VEVENT
END:VCALENDAR`;

const opts = {
  calendarId: "cal1",
  from: new Date("2026-11-28T00:00:00Z"),
  to: new Date("2026-12-12T00:00:00Z"),
  selfEmails: ["Me@Example.com"],
};

describe("parseIcs", () => {
  const events = parseIcs(ICS, opts);
  const standups = events.filter((e) => e.uid === "standup-1");

  it("expands weekly recurrences in the window, honouring EXDATE and RECURRENCE-ID overrides", () => {
    const starts = standups.map((e) => new Date(e.startsAt).toISOString());
    // 30 Nov excluded by EXDATE; 2 Dec moved to 11:00; then Fri 4, Mon 7, Wed 9, Fri 11.
    expect(starts).toEqual([
      "2026-12-02T16:00:00.000Z",
      "2026-12-04T14:30:00.000Z",
      "2026-12-07T14:30:00.000Z",
      "2026-12-09T14:30:00.000Z",
      "2026-12-11T14:30:00.000Z",
    ]);
    expect(standups[0].title).toBe("Team standup (moved)");
    expect(standups[1].title).toBe("Team standup");
  });

  it("resolves TZID times to absolute instants (09:30 Toronto EST = 14:30Z) with correct end", () => {
    const s = standups[1];
    expect(s.endsAt - s.startsAt).toBe(15 * 60_000);
    expect(s.allDay).toBe(false);
    expect(s.id).toBe(`cal1:standup-1:${s.startsAt}`);
  });

  it("keeps all-day events as whole local days", () => {
    const sangeet = events.find((e) => e.uid === "sangeet-1")!;
    expect(sangeet.allDay).toBe(true);
    const d = new Date(sangeet.startsAt);
    expect([d.getFullYear(), d.getMonth() + 1, d.getDate()]).toEqual([2026, 12, 5]);
    expect(sangeet.endsAt - sangeet.startsAt).toBeGreaterThanOrEqual(23 * 3_600_000);
    expect(sangeet.location).toBe("Taj Lands End, Mumbai");
  });

  it("reduces attendees to display names: organizer included, self and rooms excluded", () => {
    expect(standups[1].attendees).toEqual(["Boss Lady", "Priya Shah", "John Doe"]);
  });

  it("drops cancelled and out-of-window events; parses UTC times", () => {
    expect(events.some((e) => e.uid === "cancelled-1")).toBe(false);
    expect(events.some((e) => e.uid === "old-1")).toBe(false);
    const dinner = events.find((e) => e.uid === "utc-1")!;
    expect(new Date(dinner.startsAt).toISOString()).toBe("2026-12-03T18:30:00.000Z");
  });

  it("returns events sorted by start", () => {
    const s = events.map((e) => e.startsAt);
    expect([...s].sort((a, b) => a - b)).toEqual(s);
  });

  it("rejects non-calendar bodies", () => {
    expect(() => parseIcs("<html>login</html>", opts)).toThrow(/iCal/);
  });
});

describe("attendee names", () => {
  it("derives names from emails", () => {
    expect(nameFromEmail("john.doe_smith+cal@x.com")).toBe("John Doe Smith");
    expect(attendeeName({ params: { CN: "a@b.com" }, val: "mailto:a.b@c.com" })).toBe("A B");
    expect(attendeeName(undefined)).toBeNull();
  });
});

describe("normalizeIcsUrl", () => {
  it("converts webcal to https and validates", () => {
    expect(normalizeIcsUrl("webcal://p01-caldav.icloud.com/published/2/abc")).toBe("https://p01-caldav.icloud.com/published/2/abc");
    expect(normalizeIcsUrl(" https://calendar.google.com/calendar/ical/x/private-abc/basic.ics ")).toMatch(/^https:\/\/calendar\.google\.com/);
  });
  it("rejects http, other schemes, local and private targets", () => {
    expect(() => normalizeIcsUrl("http://example.com/a.ics")).toThrow();
    expect(() => normalizeIcsUrl("file:///etc/passwd")).toThrow();
    expect(() => normalizeIcsUrl("https://localhost/a.ics")).toThrow();
    expect(() => normalizeIcsUrl("webcal://192.168.1.10/a.ics")).toThrow();
    expect(() => normalizeIcsUrl("https://169.254.169.254/latest")).toThrow();
    expect(() => normalizeIcsUrl("")).toThrow();
  });
  it("masks secret tokens", () => {
    expect(maskIcsUrl("https://calendar.google.com/calendar/ical/x/private-abcdef1234567890abcdef/basic.ics")).toBe("calendar.google.com/…/basic.ics");
  });
});
