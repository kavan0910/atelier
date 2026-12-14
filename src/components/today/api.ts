"use client";
/** Typed client fetchers for the Today screen. */
import type { LooksBatchDTO } from "@/lib/stylist/dto";
import type { GeoPlace, WeatherReport, WeatherSnapshot } from "@/lib/weather/types";

export type FeedbackKind = "up" | "down" | "skip" | "wore";

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; needsLocation?: boolean };
  if (!res.ok) {
    const err = new Error(data.error ?? `Request failed (${res.status})`) as Error & { status?: number; needsLocation?: boolean };
    err.status = res.status;
    err.needsLocation = data.needsLocation;
    throw err;
  }
  return data;
}

export const fetchWeatherAt = (p: { lat: number; lon: number; name?: string }) =>
  call<{ report: WeatherReport }>(
    `/api/weather?lat=${p.lat}&lon=${p.lon}${p.name ? `&name=${encodeURIComponent(p.name)}` : ""}`,
  ).then((r) => r.report);

export const saveTodayLocation = (location: import("@/lib/weather/location-pref").TodayLocation) =>
  call<{ location: unknown }>("/api/today/location", { method: "PUT", body: JSON.stringify(location) });

/** Is location access already granted? (No prompt.) null where the browser can't say. */
export async function geoPermission(): Promise<"granted" | "denied" | "prompt" | null> {
  try {
    if (typeof navigator === "undefined" || !navigator.permissions?.query) return null;
    return (await navigator.permissions.query({ name: "geolocation" as PermissionName })).state;
  } catch {
    return null;
  }
}

export const fetchHomeWeather = () => call<{ report: WeatherReport }>("/api/weather").then((r) => r.report);

export const searchCities = (q: string) =>
  call<{ results: GeoPlace[] }>(`/api/weather?q=${encodeURIComponent(q)}`).then((r) => r.results);

export const generateLooks = (input: { date: string; occasion: string; location?: GeoPlace; weather?: WeatherSnapshot; quick?: boolean; prefetch?: boolean }) =>
  call<{ batch: LooksBatchDTO }>("/api/looks", { method: "POST", body: JSON.stringify(input) }).then((r) => r.batch);

export const fetchLatestBatch = (date: string, occasion: string) =>
  call<{ batch: LooksBatchDTO | null }>(`/api/looks?date=${date}&occasion=${encodeURIComponent(occasion)}`).then((r) => r.batch);

export const reshuffleLooks = (batchId: string, occasion: string) =>
  call<{ batch: LooksBatchDTO }>("/api/looks/reshuffle", { method: "POST", body: JSON.stringify({ batchId, occasion }) }).then(
    (r) => r.batch,
  );

export const sendFeedback = (input: { lookId: string; kind: FeedbackKind; reason?: string; date?: string }) =>
  call<{ ok: true }>("/api/feedback", { method: "POST", body: JSON.stringify(input) });

/** Local YYYY-MM-DD (the user's day, not UTC). */
export function localToday(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function getPosition(timeoutMs = 7000): Promise<{ lat: number; lon: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return reject(new Error("Geolocation unavailable"));
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      (err) => reject(err),
      { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 30 * 60_000 },
    );
  });
}
