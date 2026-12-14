"use client";
/** Typed client fetchers for the Plan screen. */
import type { DayContext } from "@/lib/calendar/day";
import type { LookDTO, LooksBatchDTO } from "@/lib/stylist/dto";
import type { GeoPlace } from "@/lib/weather/types";
import type { CalendarDTO, TripDTO } from "./types";

export async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) }, cache: "no-store" });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}

const ev = (id: string) => `/api/calendar/events/${encodeURIComponent(id)}`;

export const fetchAgenda = (from: string, days = 14) =>
  call<{ days: DayContext[]; planned: Record<string, LookDTO> }>(`/api/calendar/agenda?from=${from}&days=${days}`);
export const setOccasion = (eventId: string, occasion: string | null) =>
  call<{ event: unknown }>(ev(eventId), { method: "PATCH", body: JSON.stringify({ occasion }) });
export const looksForEvent = (eventId: string, excludeBatchId?: string) =>
  call<{ batch: LooksBatchDTO }>(`${ev(eventId)}/looks`, { method: "POST", body: JSON.stringify({ excludeBatchId }) }).then((r) => r.batch);
export const planLook = (eventId: string, lookId: string) =>
  call<{ look: LookDTO }>(`${ev(eventId)}/plan`, { method: "POST", body: JSON.stringify({ lookId }) }).then((r) => r.look);
export const clearPlan = (eventId: string) => call<{ ok: true }>(`${ev(eventId)}/plan`, { method: "DELETE" });
export const woreForEvent = (eventId: string, lookId?: string) =>
  call<{ attendees: string[] }>(`${ev(eventId)}/wore`, { method: "POST", body: JSON.stringify({ lookId }) });

export const addCalendar = (url: string, label?: string) =>
  call<{ calendar: CalendarDTO; sync: { ok: boolean; events?: number; error?: string } }>("/api/calendar", { method: "POST", body: JSON.stringify({ url, label }) });
export const syncCalendar = (id: string) =>
  call<{ calendar: CalendarDTO | null; sync: { ok: boolean; events?: number; error?: string } }>(`/api/calendar/${id}`, { method: "POST" });
export const removeCalendar = (id: string) => call<{ ok: true }>(`/api/calendar/${id}`, { method: "DELETE" });

export type TripInput = { destination: GeoPlace; startDate: string; endDate: string; occasions: string[] };
export const createTrip = (t: TripInput) => call<{ trip: TripDTO }>("/api/trips", { method: "POST", body: JSON.stringify(t) }).then((r) => r.trip);
export const updateTrip = (id: string, patch: Partial<TripInput> & { packed?: string[] }) =>
  call<{ trip: TripDTO }>(`/api/trips/${id}`, { method: "PATCH", body: JSON.stringify(patch) }).then((r) => r.trip);
export const deleteTrip = (id: string) => call<{ ok: true }>(`/api/trips/${id}`, { method: "DELETE" });
export const buildCapsule = (id: string) =>
  call<{ trip: TripDTO; uncovered: string[]; source: "ai" | "rules" }>(`/api/trips/${id}/capsule`, { method: "POST" });
export const searchCities = (q: string) => call<{ results: GeoPlace[] }>(`/api/weather?q=${encodeURIComponent(q)}`).then((r) => r.results);

/** Local YYYY-MM-DD. */
export function localDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
