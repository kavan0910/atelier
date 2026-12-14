import { describe, expect, it } from "vitest";
import { fallbackOccasion, inferOccasionByRules } from "./occasion";
import { buildDayContext, effectiveOccasion, type DayEvent } from "./day";

const r = (title: string, attendeeCount = 0, location?: string) => inferOccasionByRules({ title, attendeeCount, location });

describe("inferOccasionByRules", () => {
  it.each([
    ["Team standup", "office"],
    ["1:1 with Priya", "office"],
    ["Client presentation — Q4", "office"],
    ["Sprint retro", "office"],
    ["Riya's Sangeet", "wedding"],
    ["Mehendi ceremony", "wedding"],
    ["Wedding reception", "wedding"],
    ["Diwali puja at home", "celebration"],
    ["Eid lunch", "celebration"],
    ["Christmas dinner with family", "celebration"],
    ["Sangeet at the Taj", "wedding"],
    ["Morning yoga", "gym"],
    ["Run club", "gym"],
    ["Flight AC 856 to London", "travel"],
    ["Drinks with the team", "party"],
    ["Black tie gala", "formal"],
    ["Brunch", "casual"],
    ["WFH", "lounge"],
  ])("%s → %s", (title, occ) => {
    expect(r(title)).toBe(occ);
  });

  it("dinner for two is a date, dinner for a group is a party", () => {
    expect(r("Dinner with Sam", 1)).toBe("date");
    expect(r("Dinner", 5)).toBe("party");
  });

  it("does not confuse brunch with run or workout with work", () => {
    expect(r("brunch")).toBe("casual");
    expect(r("workout")).toBe("gym");
  });

  it("returns null for unknown titles (sent to AI) and falls back deterministically", () => {
    expect(r("Ananya")).toBeNull();
    const weekday10am = new Date(2026, 11, 2, 10, 0).getTime(); // Wed
    const saturday = new Date(2026, 11, 5, 10, 0).getTime();
    expect(fallbackOccasion({ title: "Ananya", attendeeCount: 2, startsAt: weekday10am })).toBe("office");
    expect(fallbackOccasion({ title: "Ananya", attendeeCount: 2, startsAt: saturday })).toBe("casual");
    expect(fallbackOccasion({ title: "Ananya", attendeeCount: 0, startsAt: weekday10am })).toBe("casual");
  });
});

const ev = (p: Partial<DayEvent> & Pick<DayEvent, "id" | "startsAt" | "endsAt">): DayEvent => ({
  calendarId: "c",
  title: p.id,
  location: null,
  allDay: false,
  attendees: [],
  occasion: "casual",
  occasionOverride: null,
  ...p,
});

describe("buildDayContext", () => {
  const at = (h: number, d = 2) => new Date(2026, 11, d, h).getTime();
  const events = [
    ev({ id: "gym", startsAt: at(7), endsAt: at(8), occasion: "gym" }),
    ev({ id: "standup", startsAt: at(9), endsAt: at(10), occasion: "office", attendees: ["Priya", "John"] }),
    ev({ id: "sangeet", startsAt: at(19), endsAt: at(23), occasion: "wedding", attendees: ["Riya", "priya"] }),
    ev({ id: "tomorrow", startsAt: at(9, 3), endsAt: at(10, 3), occasion: "office" }),
    ev({ id: "ooo", title: "Reminder: pay rent", startsAt: at(12), endsAt: at(13), occasion: "formal" }),
  ];

  it("picks the most dress-defining event, merges attendees, and ignores other days and noise", () => {
    const d = buildDayContext("2026-12-02", events);
    expect(d.events.map((e) => e.id)).toEqual(["gym", "standup", "ooo", "sangeet"]);
    expect(d.primaryOccasion).toBe("wedding");
    expect(d.primaryEventId).toBe("sangeet");
    expect(d.attendees).toEqual(["Priya", "John", "Riya"]);
  });

  it("respects user overrides", () => {
    const d = buildDayContext("2026-12-02", [{ ...events[1], occasionOverride: "formal" }, events[0]]);
    expect(d.primaryOccasion).toBe("formal");
    expect(effectiveOccasion({ occasion: "office", occasionOverride: null })).toBe("office");
  });

  it("returns null primary for an empty day", () => {
    expect(buildDayContext("2026-12-10", events).primaryOccasion).toBeNull();
  });
});
