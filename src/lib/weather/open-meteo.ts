/**
 * Open-Meteo forecast (free, no key). `parseForecast` is pure and unit-tested; `buildForecastUrl` too.
 * Network calls live in `./index.ts` (server-only) so this file stays importable from tests.
 */
import type { DailyPoint, GeoPlace, HourlyPoint, WeatherReport, WeatherSnapshot } from "./types";

export const FORECAST_ENDPOINT = "https://api.open-meteo.com/v1/forecast";
export const GEOCODE_ENDPOINT = "https://geocoding-api.open-meteo.com/v1/search";

const HOURLY = ["temperature_2m", "apparent_temperature", "precipitation_probability", "weather_code", "is_day"] as const;
const CURRENT = ["temperature_2m", "apparent_temperature", "precipitation", "weather_code", "is_day", "wind_speed_10m"] as const;
const DAILY = ["temperature_2m_max", "temperature_2m_min", "precipitation_probability_max", "weather_code"] as const;

export function buildForecastUrl(lat: number, lon: number): string {
  const u = new URL(FORECAST_ENDPOINT);
  u.searchParams.set("latitude", lat.toFixed(3));
  u.searchParams.set("longitude", lon.toFixed(3));
  u.searchParams.set("current", CURRENT.join(","));
  u.searchParams.set("hourly", HOURLY.join(","));
  u.searchParams.set("daily", DAILY.join(","));
  u.searchParams.set("timezone", "auto");
  u.searchParams.set("forecast_days", "7");
  u.searchParams.set("wind_speed_unit", "kmh");
  return u.toString();
}

/** Shape of the parts of the Open-Meteo response we read. */
export type OpenMeteoForecast = {
  timezone?: string;
  current?: {
    time: string;
    temperature_2m: number;
    apparent_temperature: number;
    weather_code: number;
    is_day: number;
    wind_speed_10m: number;
  };
  hourly?: {
    time: string[];
    temperature_2m: number[];
    apparent_temperature: number[];
    precipitation_probability: (number | null)[];
    weather_code: number[];
    is_day: number[];
  };
  daily?: {
    time: string[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    precipitation_probability_max: (number | null)[];
    weather_code: number[];
  };
};

export class WeatherParseError extends Error {}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function parseForecast(json: OpenMeteoForecast, location: GeoPlace, fetchedAt = Date.now()): WeatherReport {
  const c = json.current;
  const h = json.hourly;
  const d = json.daily;
  if (!c || !h || !d || !h.time?.length || !d.time?.length) throw new WeatherParseError("Unexpected forecast response");

  const hourly: HourlyPoint[] = h.time.map((time, i) => ({
    time,
    tempC: r1(h.temperature_2m[i]),
    feelsLikeC: r1(h.apparent_temperature[i]),
    precipitationProb: h.precipitation_probability[i] ?? 0,
    code: h.weather_code[i],
    isDay: h.is_day[i] === 1,
  }));
  const daily: DailyPoint[] = d.time.map((date, i) => ({
    date,
    minC: r1(d.temperature_2m_min[i]),
    maxC: r1(d.temperature_2m_max[i]),
    precipitationProb: d.precipitation_probability_max[i] ?? 0,
    code: d.weather_code[i],
  }));

  const today = c.time.slice(0, 10);
  const hourStart = `${c.time.slice(0, 13)}:00`;
  const startIdx = Math.max(0, hourly.findIndex((p) => p.time >= hourStart));
  let window = hourly.slice(startIdx).filter((p) => p.time.slice(0, 10) === today);
  if (window.length < 6) window = hourly.slice(startIdx, startIdx + 6);
  const day = daily.find((x) => x.date === today) ?? daily[0];
  const nowHour = hourly[startIdx];

  const current: WeatherSnapshot = {
    tempC: r1(c.temperature_2m),
    feelsLikeC: r1(c.apparent_temperature),
    minC: day.minC,
    maxC: day.maxC,
    precipitationProb: nowHour?.precipitationProb ?? 0,
    code: c.weather_code,
    isDay: c.is_day === 1,
    windKph: r1(c.wind_speed_10m),
  };

  const daytime = window.filter((p) => {
    const hr = Number(p.time.slice(11, 13));
    return hr >= 7 && hr <= 21;
  });
  const span = daytime.length ? daytime : window;
  const meanFeels = span.reduce((s, p) => s + p.feelsLikeC, 0) / Math.max(1, span.length);
  const forDressing: WeatherSnapshot = {
    ...current,
    feelsLikeC: r1(Math.min(current.feelsLikeC, meanFeels)),
    precipitationProb: Math.max(current.precipitationProb, ...window.map((p) => p.precipitationProb)),
    code: worstCode([current.code, ...window.map((p) => p.code)]),
  };

  return { location, timezone: json.timezone ?? "auto", today, current, forDressing, hourly: window, daily, fetchedAt };
}

/** Pick the most "dress-relevant" WMO code: precipitation beats clouds beats clear. */
export function worstCode(codes: number[]): number {
  const rank = (c: number) => (c >= 95 ? 6 : c >= 71 && c <= 86 && !(c >= 80 && c <= 82) ? 5 : c >= 61 ? 4 : c >= 51 ? 3 : c >= 45 ? 2 : c >= 3 ? 1 : 0);
  return codes.reduce((best, c) => (rank(c) > rank(best) ? c : best), codes[0] ?? 0);
}

/** Snapshot for a specific forecast date (falls back to today's dressing snapshot). */
export function snapshotForDate(report: WeatherReport, date: string): WeatherSnapshot {
  if (date === report.today) return report.forDressing;
  const day = report.daily.find((x) => x.date === date);
  if (!day) return report.forDressing;
  const mean = (day.minC + day.maxC) / 2;
  return {
    tempC: r1(mean),
    feelsLikeC: r1(mean - 1),
    minC: day.minC,
    maxC: day.maxC,
    precipitationProb: day.precipitationProb,
    code: day.code,
    isDay: true,
    windKph: report.current.windKph,
  };
}

export type GeocodeResult = { name: string; latitude: number; longitude: number; country?: string; admin1?: string };

export function parseGeocode(json: { results?: GeocodeResult[] }): GeoPlace[] {
  return (json.results ?? []).map((c) => ({
    name: [c.name, c.admin1, c.country].filter(Boolean).join(", "),
    lat: c.latitude,
    lon: c.longitude,
  }));
}
