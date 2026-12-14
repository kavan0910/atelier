import { describe, expect, it } from "vitest";
import { MOVED_KM, distanceKm, parseTodayLocation } from "./location-pref";

describe("Today's saved location", () => {
  it("accepts a picked city or the device mode, and rejects anything else", () => {
    expect(parseTodayLocation({ mode: "place", place: { name: "Toronto", lat: 43.65, lon: -79.38 } })).toEqual({ mode: "place", place: { name: "Toronto", lat: 43.65, lon: -79.38 } });
    expect(parseTodayLocation({ mode: "device", last: null })).toEqual({ mode: "device", last: null });
    expect(parseTodayLocation({ mode: "device", last: { name: "Here", lat: 19.07, lon: 72.87 } })?.mode).toBe("device");
    expect(parseTodayLocation({ mode: "place", place: { name: "X", lat: 200, lon: 0 } })).toBeNull();
    expect(parseTodayLocation({ mode: "elsewhere" })).toBeNull();
    expect(parseTodayLocation(null)).toBeNull();
  });
  it("counts a move of a couple of kilometres, not GPS jitter", () => {
    const home = { lat: 43.6532, lon: -79.3832 };
    expect(distanceKm(home, { lat: 43.6535, lon: -79.3829 })).toBeLessThan(MOVED_KM);
    expect(distanceKm(home, { lat: 43.7, lon: -79.4 })).toBeGreaterThan(MOVED_KM);
    expect(Math.round(distanceKm(home, { lat: 45.5019, lon: -73.5674 }))).toBe(504); // Toronto → Montréal
  });
});
