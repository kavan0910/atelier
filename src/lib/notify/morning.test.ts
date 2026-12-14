import { describe, expect, it } from "vitest";
import { localParts, lookSummary, morningCopy, morningDue, parseHHMM, MORNING_WINDOW_MIN } from "./morning";

const at = (iso: string) => Date.parse(iso);

describe("localParts", () => {
  it("computes the local date and minutes in a timezone", () => {
    expect(localParts(at("2026-11-29T01:45:00Z"), "Asia/Kolkata")).toEqual({ date: "2026-11-29", minutes: 7 * 60 + 15 });
    expect(localParts(at("2026-11-29T01:45:00Z"), "America/Toronto")).toEqual({ date: "2026-11-28", minutes: 20 * 60 + 45 });
    expect(localParts(at("2026-11-29T01:45:00Z"), "Not/AZone").date).toBe("2026-11-29");
  });
  it("parses HH:MM", () => {
    expect(parseHHMM("07:30")).toBe(450);
    expect(parseHHMM("7:05")).toBe(425);
    expect(parseHHMM("24:00")).toBeNull();
  });
});

describe("morningDue", () => {
  const cfg = { time: "07:30", timezone: "Asia/Kolkata" }; // 07:30 IST = 02:00Z
  const never = () => false;

  it("is not due before the chosen time", () => {
    expect(morningDue(at("2026-11-29T01:55:00Z"), cfg, never).due).toBe(false);
  });
  it("is due at and shortly after the chosen time, keyed by the local date", () => {
    const r = morningDue(at("2026-11-29T02:00:00Z"), cfg, never);
    expect(r).toEqual({ due: true, localDate: "2026-11-29", dedupeKey: "morning:2026-11-29" });
    expect(morningDue(at("2026-11-29T04:00:00Z"), cfg, never).due).toBe(true); // catch-up after sleep
  });
  it("stops after the catch-up window", () => {
    const late = at("2026-11-29T02:00:00Z") + MORNING_WINDOW_MIN * 60_000;
    expect(morningDue(late, cfg, never).due).toBe(false);
  });
  it("fires once per local day: a sent key blocks every later tick that day, the next day fires again", () => {
    const sent = new Set<string>();
    const ticks: boolean[] = [];
    for (let t = at("2026-11-29T01:50:00Z"); t < at("2026-11-29T06:00:00Z"); t += 5 * 60_000) {
      const r = morningDue(t, cfg, (k) => sent.has(k));
      if (r.due) sent.add(r.dedupeKey);
      ticks.push(r.due);
    }
    expect(ticks.filter(Boolean)).toHaveLength(1);
    expect(morningDue(at("2026-11-30T02:05:00Z"), cfg, (k) => sent.has(k)).due).toBe(true);
  });
  it("handles a timezone where the local day differs from UTC", () => {
    const r = morningDue(at("2026-11-29T12:35:00Z"), { time: "07:30", timezone: "America/Toronto" }, never);
    expect(r).toMatchObject({ due: true, localDate: "2026-11-29" });
  });
  it("ignores malformed times", () => {
    expect(morningDue(at("2026-11-29T02:00:00Z"), { time: "7am", timezone: "Asia/Kolkata" }, never).due).toBe(false);
  });
});

describe("copy", () => {
  it("summarises the safe look", () => {
    expect(lookSummary(["White oxford", "Grey trousers", "Tan loafers"])).toBe("White oxford, Grey trousers & Tan loafers");
    const c = morningCopy({ names: ["White tee", "Jeans"], occasion: "office", tempC: 11.6, eventTitle: "Team standup" });
    expect(c.title).toBe("Today: White tee & Jeans");
    expect(c.body).toContain("For Team standup · 12°");
    expect(morningCopy({ names: [], occasion: "casual" }).title).toBe("Today's look");
  });
});
