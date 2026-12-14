import "server-only";
/**
 * Weather service: Open-Meteo forecast + geocoding with a short in-memory cache.
 * Only coordinates (rounded to ~100 m) or a typed city name leave the Mac.
 */
import { TtlCache } from "./cache";
import {
  GEOCODE_ENDPOINT,
  buildForecastUrl,
  parseForecast,
  parseGeocode,
  type GeocodeResult,
  type OpenMeteoForecast,
} from "./open-meteo";
import type { GeoPlace, WeatherReport } from "./types";

export type { GeoPlace, WeatherReport, WeatherSnapshot, HourlyPoint, DailyPoint } from "./types";
export { snapshotForDate } from "./open-meteo";
export { wmoLabel, shortConditions } from "./describe";

const FORECAST_TTL = 10 * 60_000;
const GEOCODE_TTL = 24 * 60 * 60_000;
const g = globalThis as unknown as { __atelierWeather?: TtlCache<WeatherReport>; __atelierGeo?: TtlCache<GeoPlace[]> };
const forecasts = (g.__atelierWeather ??= new TtlCache<WeatherReport>(200));
const geocodes = (g.__atelierGeo ??= new TtlCache<GeoPlace[]>(200));

export class WeatherUnavailableError extends Error {}

/** Label from the IANA timezone ("America/Toronto" → "Toronto") when no city name is known. */
function labelFromTimezone(tz: string | undefined): string {
  const last = tz?.split("/").pop();
  return last && last !== "auto" && last !== "GMT" ? last.replace(/_/g, " ") : "Current location";
}

export function validCoords(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

export async function getWeather(lat: number, lon: number, name?: string): Promise<WeatherReport> {
  if (!validCoords(lat, lon)) throw new WeatherUnavailableError("Invalid coordinates");
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const hit = forecasts.get(key);
  if (hit) return name && hit.location.name !== name ? { ...hit, location: { ...hit.location, name } } : hit;

  let json: OpenMeteoForecast;
  try {
    const res = await fetch(buildForecastUrl(lat, lon), { signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
    json = (await res.json()) as OpenMeteoForecast;
  } catch (e) {
    throw new WeatherUnavailableError(e instanceof Error ? e.message : "Weather unavailable");
  }
  const report = parseForecast(json, { name: name?.trim() || labelFromTimezone(json.timezone), lat, lon });
  forecasts.set(key, report, FORECAST_TTL);
  return report;
}

export async function searchCities(q: string): Promise<GeoPlace[]> {
  const query = q.trim().slice(0, 100);
  if (query.length < 2) return [];
  const key = query.toLowerCase();
  const hit = geocodes.get(key);
  if (hit) return hit;
  const u = new URL(GEOCODE_ENDPOINT);
  u.searchParams.set("name", query);
  u.searchParams.set("count", "6");
  u.searchParams.set("language", "en");
  u.searchParams.set("format", "json");
  try {
    const res = await fetch(u, { signal: AbortSignal.timeout(6000), cache: "no-store" });
    if (!res.ok) throw new Error(`Geocoding ${res.status}`);
    const places = parseGeocode((await res.json()) as { results?: GeocodeResult[] });
    geocodes.set(key, places, GEOCODE_TTL);
    return places;
  } catch (e) {
    throw new WeatherUnavailableError(e instanceof Error ? e.message : "City search unavailable");
  }
}
