/**
 * Trip weather: Open-Meteo daily forecast inside the 16-day window, Open-Meteo climate model
 * (EC_Earth3P_HR daily projections) beyond it. URL builders + parsers are pure; fetching lives in service.ts.
 */
import type { Weather } from "../stylist/types";

export const FORECAST_ENDPOINT = "https://api.open-meteo.com/v1/forecast";
export const CLIMATE_ENDPOINT = "https://climate-api.open-meteo.com/v1/climate";
export const FORECAST_WINDOW_DAYS = 16;

export type TripDayWeather = { date: string; minC: number; maxC: number; precipitationProb: number; code: number; source: "forecast" | "climate" };

const r1 = (n: number) => Math.round(n * 10) / 10;

export function buildTripForecastUrl(lat: number, lon: number, start: string, end: string): string {
  const u = new URL(FORECAST_ENDPOINT);
  u.searchParams.set("latitude", lat.toFixed(3));
  u.searchParams.set("longitude", lon.toFixed(3));
  u.searchParams.set("daily", "temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code");
  u.searchParams.set("timezone", "auto");
  u.searchParams.set("start_date", start);
  u.searchParams.set("end_date", end);
  return u.toString();
}

export function buildClimateUrl(lat: number, lon: number, start: string, end: string): string {
  const u = new URL(CLIMATE_ENDPOINT);
  u.searchParams.set("latitude", lat.toFixed(3));
  u.searchParams.set("longitude", lon.toFixed(3));
  u.searchParams.set("start_date", start);
  u.searchParams.set("end_date", end);
  u.searchParams.set("models", "EC_Earth3P_HR");
  u.searchParams.set("daily", "temperature_2m_max,temperature_2m_min,precipitation_sum");
  return u.toString();
}

type ForecastJson = {
  daily?: { time: string[]; temperature_2m_max: (number | null)[]; temperature_2m_min: (number | null)[]; precipitation_probability_max?: (number | null)[]; weather_code?: (number | null)[] };
};
type ClimateJson = {
  daily?: { time: string[]; temperature_2m_max: (number | null)[]; temperature_2m_min: (number | null)[]; precipitation_sum?: (number | null)[] };
};

export function parseTripForecast(json: ForecastJson): TripDayWeather[] {
  const d = json.daily;
  if (!d?.time?.length) return [];
  return d.time.flatMap((date, i) => {
    const max = d.temperature_2m_max[i];
    const min = d.temperature_2m_min[i];
    if (max == null || min == null) return [];
    return [{ date, minC: r1(min), maxC: r1(max), precipitationProb: d.precipitation_probability_max?.[i] ?? 0, code: d.weather_code?.[i] ?? 2, source: "forecast" as const }];
  });
}

/** Climate projections have no probability or WMO code: derive both from the precipitation sum. */
export function parseClimate(json: ClimateJson): TripDayWeather[] {
  const d = json.daily;
  if (!d?.time?.length) return [];
  return d.time.flatMap((date, i) => {
    const max = d.temperature_2m_max[i];
    const min = d.temperature_2m_min[i];
    if (max == null || min == null) return [];
    const mm = d.precipitation_sum?.[i] ?? 0;
    const prob = mm >= 5 ? 70 : mm >= 1 ? 45 : 10;
    return [{ date, minC: r1(min), maxC: r1(max), precipitationProb: prob, code: mm >= 2 ? (max <= 1 ? 71 : 61) : 2, source: "climate" as const }];
  });
}

/** Stylist weather snapshot for a trip day: dress for slightly below the daily mean. */
export function toSnapshot(d: TripDayWeather): Weather {
  const mean = (d.minC + d.maxC) / 2;
  return { tempC: r1(mean), feelsLikeC: r1(mean - 1), minC: d.minC, maxC: d.maxC, precipitationProb: d.precipitationProb, code: d.code, isDay: true, windKph: 10 };
}

/** Split [start, end] into the part inside the forecast window and the part beyond it. */
export function splitWindow(start: string, end: string, today: string): { forecast: [string, string] | null; climate: [string, string] | null } {
  const lastForecast = addDays(today, FORECAST_WINDOW_DAYS - 1);
  const fStart = start < today ? today : start;
  const forecast: [string, string] | null = fStart <= end && fStart <= lastForecast ? [fStart, end < lastForecast ? end : lastForecast] : null;
  const cStart = start > lastForecast ? start : addDays(lastForecast, 1);
  const climate: [string, string] | null = cStart <= end ? [cStart, end] : null;
  return { forecast, climate };
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function datesBetween(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end && out.length < 60; d = addDays(d, 1)) out.push(d);
  return out;
}

/** "☂ 12–18°" style note for a day (☂ marks rain likely — the checklist adds an umbrella). */
export function weatherNote(d: TripDayWeather | undefined): string {
  if (!d) return "No forecast";
  const rain = d.precipitationProb >= 50 || (d.code >= 51 && d.code <= 99);
  const snow = d.code >= 71 && d.code <= 77;
  return `${snow ? "❄ " : rain ? "☂ " : ""}${Math.round(d.minC)} to ${Math.round(d.maxC)}°${d.source === "climate" ? " (typical)" : ""}`;
}
