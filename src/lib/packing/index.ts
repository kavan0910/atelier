import "server-only";
/**
 * Trips + packing (SPEC §9): destination + dates + per-day occasions → forecast → capsule → checklist.
 * `trips.occasions[i]` is the occasion for day i of the trip (missing → "casual").
 * `trips.packed` holds checked checklist keys: item ids, or `extra:<name>` for essentials.
 */
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db/client";
import { aiStatus, generateObject } from "@/lib/ai/provider";
import { OUTPUT_COPY_RULE, plainCopy } from "@/lib/copy";
import { listItems } from "@/lib/wardrobe/queries";
import { toLocalDate } from "@/lib/stylist/rules";
import { buildCapsule } from "./capsule";
import { getIndianWear } from "@/lib/wardrobe/indian-wear-server";
import { essentialsFor } from "./essentials";
export { essentialsFor };
import {
  buildClimateUrl,
  buildTripForecastUrl,
  datesBetween,
  parseClimate,
  parseTripForecast,
  splitWindow,
  toSnapshot,
  weatherNote,
  type TripDayWeather,
} from "./forecast";

export type Trip = typeof schema.trips.$inferSelect;
export type TripPlan = NonNullable<Trip["plan"]>;
export const MAX_TRIP_DAYS = 30;

export class TripError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function newId(prefix: string): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export const TripInputSchema = z.object({
  destination: z.object({ name: z.string().trim().min(1).max(200), lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  occasions: z.array(z.string().trim().min(1).max(40)).max(MAX_TRIP_DAYS).default([]),
});
export type TripInput = z.infer<typeof TripInputSchema>;

function checkDates(start: string, end: string) {
  if (end < start) throw new TripError(400, "The trip ends before it starts.");
  if (datesBetween(start, end).length > MAX_TRIP_DAYS) throw new TripError(400, `Trips can be up to ${MAX_TRIP_DAYS} days.`);
}

export function listTrips(userId: string): Trip[] {
  return db.select().from(schema.trips).where(eq(schema.trips.userId, userId)).orderBy(desc(schema.trips.startDate)).all();
}

export function getTrip(userId: string, id: string): Trip | null {
  return db.select().from(schema.trips).where(and(eq(schema.trips.userId, userId), eq(schema.trips.id, id))).get() ?? null;
}

export function createTrip(userId: string, input: TripInput): Trip {
  checkDates(input.startDate, input.endDate);
  const id = newId("trip");
  db.insert(schema.trips).values({ id, userId, destination: input.destination, startDate: input.startDate, endDate: input.endDate, occasions: input.occasions, plan: null, packed: [] }).run();
  return getTrip(userId, id)!;
}

export function updateTrip(userId: string, id: string, patch: Partial<TripInput> & { packed?: string[] }): Trip {
  const trip = getTrip(userId, id);
  if (!trip) throw new TripError(404, "Trip not found.");
  const start = patch.startDate ?? trip.startDate;
  const end = patch.endDate ?? trip.endDate;
  checkDates(start, end);
  const planChanged = patch.destination || patch.startDate || patch.endDate || patch.occasions;
  db.update(schema.trips)
    .set({
      ...(patch.destination ? { destination: patch.destination } : {}),
      startDate: start,
      endDate: end,
      ...(patch.occasions ? { occasions: patch.occasions } : {}),
      ...(patch.packed ? { packed: [...new Set(patch.packed)].slice(0, 300) } : {}),
      // Changing the brief invalidates the capsule; the UI regenerates.
      ...(planChanged ? { plan: null } : {}),
    })
    .where(and(eq(schema.trips.userId, userId), eq(schema.trips.id, id)))
    .run();
  return getTrip(userId, id)!;
}

export function deleteTrip(userId: string, id: string): boolean {
  return db.delete(schema.trips).where(and(eq(schema.trips.userId, userId), eq(schema.trips.id, id))).run().changes > 0;
}

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000), cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** Per-day weather for the trip: forecast within 16 days, climate projection beyond. Missing days are omitted. */
export async function tripWeather(trip: Pick<Trip, "destination" | "startDate" | "endDate">, today = toLocalDate(Date.now())): Promise<Map<string, TripDayWeather>> {
  const { lat, lon } = trip.destination;
  const w = splitWindow(trip.startDate, trip.endDate, today);
  const [f, c] = await Promise.all([
    w.forecast ? getJson<Parameters<typeof parseTripForecast>[0]>(buildTripForecastUrl(lat, lon, ...w.forecast)) : null,
    w.climate ? getJson<Parameters<typeof parseClimate>[0]>(buildClimateUrl(lat, lon, ...w.climate)) : null,
  ]);
  const out = new Map<string, TripDayWeather>();
  for (const d of [...(f ? parseTripForecast(f) : []), ...(c ? parseClimate(c) : [])]) out.set(d.date, d);
  return out;
}

const PackingAiSchema = z.object({
  notes: z.string().max(600),
  days: z.array(z.object({ date: z.string(), note: z.string().max(160) })).max(MAX_TRIP_DAYS),
});

const PACKING_SYSTEM = `You are a concise travel stylist. You get a trip (destination, per-day weather and occasion) and a
capsule wardrobe already chosen by a rules engine, with the outfit for each day. Do NOT change the items.
Write: "notes" — 2-3 short sentences of packing advice (layering, fabrics, what to wear on the plane, care);
"days" — one short styling note per date (max 15 words). Neutral voice, no emojis.
${OUTPUT_COPY_RULE}`;

function fallbackNotes(trip: Trip, itemCount: number, weather: Map<string, TripDayWeather>, uncovered: string[]): string {
  const days = datesBetween(trip.startDate, trip.endDate);
  const ws = [...weather.values()];
  const parts = [`${itemCount} pieces for ${days.length} day${days.length > 1 ? "s" : ""} in ${trip.destination.name.split(",")[0]}.`];
  if (ws.length) {
    const lo = Math.round(Math.min(...ws.map((w) => w.minC)));
    const hi = Math.round(Math.max(...ws.map((w) => w.maxC)));
    parts.push(`Expect ${lo} to ${hi}°C.`);
    const wet = ws.filter((w) => w.precipitationProb >= 50).length;
    if (wet) parts.push(`Rain likely on ${wet} day${wet > 1 ? "s" : ""}. Pack an umbrella and skip suede.`);
    if (hi - lo >= 12) parts.push("Days are much warmer than nights. Wear layers you can take off.");
  } else parts.push("No forecast available. Pack one warmer layer.");
  parts.push("Wear the bulkiest pieces while travelling.");
  if (uncovered.length) parts.push(`Nothing in the wardrobe fits ${uncovered.join(", ")}. Add a piece for it.`);
  return parts.join(" ");
}

/** Build (and store) the capsule for a trip. AI adds notes when configured; deterministic otherwise. */
export async function generateCapsule(userId: string, tripId: string): Promise<{ trip: Trip; uncovered: string[]; source: "ai" | "rules" }> {
  const trip = getTrip(userId, tripId);
  if (!trip) throw new TripError(404, "Trip not found.");
  const weather = await tripWeather(trip);
  const dates = datesBetween(trip.startDate, trip.endDate);
  const indianWear = getIndianWear(userId).on;
  const days = dates.map((date, i) => ({
    indianWear,
    date,
    occasion: trip.occasions[i] || trip.occasions[trip.occasions.length - 1] || "casual",
    weather: weather.has(date) ? toSnapshot(weather.get(date)!) : null,
  }));
  const owned = listItems(userId, { status: "owned" });
  const capsule = buildCapsule(owned, days);

  const plan: TripPlan = {
    itemIds: capsule.itemIds,
    days: capsule.days.map((d) => ({ ...d, note: weatherNote(weather.get(d.date)) })),
    notes: fallbackNotes(trip, capsule.itemIds.length, weather, capsule.uncovered),
  };

  let source: "ai" | "rules" = "rules";
  if (aiStatus().text && capsule.itemIds.length) {
    const byId = new Map(owned.map((i) => [i.id, i]));
    const describe = (id: string) => {
      const i = byId.get(id);
      return i ? `${i.name || i.category} (${i.colors[0]?.name ?? ""} ${i.category})` : id;
    };
    try {
      const res = await generateObject({
        task: "packing",
        system: PACKING_SYSTEM,
        cacheSystem: true,
        schemaName: "packing_notes",
        schema: PackingAiSchema,
        maxTokens: 1500,
        parts: [
          {
            type: "text",
            text: JSON.stringify({
              destination: trip.destination.name,
              capsule: capsule.itemIds.map(describe),
              days: plan.days.map((d) => ({ date: d.date, occasion: d.occasion, weather: d.note, outfit: d.itemIds.map(describe) })),
            }),
          },
        ],
      });
      const notesByDate = new Map(res.days.map((d) => [d.date, plainCopy(d.note)]));
      plan.notes = plainCopy(res.notes) || plan.notes;
      plan.days = plan.days.map((d) => (notesByDate.get(d.date) ? { ...d, note: `${d.note} · ${notesByDate.get(d.date)}` } : d));
      source = "ai";
    } catch (e) {
      console.warn("[packing] AI notes unavailable, using rules:", e instanceof Error ? e.message : e);
    }
  }

  // Keep checklist ticks only for things still in the plan.
  const keep = new Set([...plan.itemIds, ...essentialsFor(plan).map((e) => e.key)]);
  db.update(schema.trips)
    .set({ plan, packed: trip.packed.filter((k) => keep.has(k)) })
    .where(and(eq(schema.trips.userId, userId), eq(schema.trips.id, tripId)))
    .run();
  return { trip: getTrip(userId, tripId)!, uncovered: capsule.uncovered, source };
}

