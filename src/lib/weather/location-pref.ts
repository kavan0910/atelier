/**
 * Where Today's weather comes from, saved on the account (not just one browser), so it stays put across visits,
 * devices and the home-screen app:
 *   { mode: "place", place }   a city you picked: fixed until you change it
 *   { mode: "device", last }   your device's location: opens on the last place found, then re-checks quietly
 *                              (only when location access is already granted) and moves when you've moved
 */
import type { GeoPlace } from "./types";

export type TodayLocation = { mode: "place"; place: GeoPlace } | { mode: "device"; last: GeoPlace | null };

/** Distance in km between two points (haversine). */
export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** A device fix this far from the last one counts as having moved. */
export const MOVED_KM = 2;

const okPlace = (p: unknown): p is GeoPlace => {
  const g = p as GeoPlace | null;
  return !!g && typeof g.name === "string" && Number.isFinite(g.lat) && Number.isFinite(g.lon) && Math.abs(g.lat) <= 90 && Math.abs(g.lon) <= 180;
};

/** Validate a stored or posted value; null when it isn't a usable preference. */
export function parseTodayLocation(v: unknown): TodayLocation | null {
  const o = v as { mode?: unknown; place?: unknown; last?: unknown } | null;
  if (!o || typeof o !== "object") return null;
  if (o.mode === "place" && okPlace(o.place)) return { mode: "place", place: { name: o.place.name.slice(0, 120), lat: o.place.lat, lon: o.place.lon } };
  if (o.mode === "device") return { mode: "device", last: okPlace(o.last) ? { name: o.last.name.slice(0, 120), lat: o.last.lat, lon: o.last.lon } : null };
  return null;
}
