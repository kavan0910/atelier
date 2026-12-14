import { connection } from "next/server";
import { z } from "zod";
import { composeShared, getLatestBatch, likelyOccasions, prefetchOccasions } from "@/lib/stylist/compose";
import { ApiError, DateStr, PlaceSchema, WeatherSchema, body, json, route } from "@/lib/stylist/http";
import { getWeather, snapshotForDate } from "@/lib/weather";
import { getDayContext } from "@/lib/calendar";

/** GET /api/looks?date=YYYY-MM-DD&occasion=office → the latest batch for that day (or { batch: null }). */
export const GET = route(async (req, user) => {
  await connection(); // better-sqlite3 is synchronous: keep this out of prerendering
  const sp = new URL(req.url).searchParams;
  const date = DateStr.safeParse(sp.get("date"));
  if (!date.success) throw new ApiError(400, "date must be YYYY-MM-DD");
  return json({ batch: getLatestBatch(user.id, date.data, sp.get("occasion") ?? undefined) });
});

const GenerateSchema = z.object({
  date: DateStr,
  occasion: z.string().trim().min(1).max(80),
  location: PlaceSchema.optional(),
  weather: WeatherSchema.optional(),
  /** Reshuffle: avoid repeating this batch's looks. */
  excludeBatchId: z.string().max(80).optional(),
  attendees: z.array(z.string().max(80)).max(50).optional(),
  /** Instant draft (no AI): shown while the real looks are composed. */
  quick: z.boolean().optional(),
  /** After composing, pre-compose a few other likely occasions in the background. */
  prefetch: z.boolean().optional(),
});

/** POST /api/looks → compose three looks (Safe / Elevated / Wildcard) and persist them as one batch. */
export const POST = route(async (req, user) => {
  const input = await body(req, GenerateSchema);
  let weather = input.weather;
  if (!weather && input.location) {
    try {
      const report = await getWeather(input.location.lat, input.location.lon, input.location.name);
      weather = snapshotForDate(report, input.date);
    } catch {
      weather = undefined; // compose without weather rather than fail
    }
  }
  // Seen-by memory: unless the client says otherwise, dress for everyone on today's calendar.
  const attendees = input.attendees ?? getDayContext(user.id, input.date).attendees;
  const { prefetch, ...rest } = input;
  const batch = await composeShared(user.id, { ...rest, weather, attendees });
  // Warm the occasions you're likely to switch to (one at a time, after this one, not awaited).
  if (prefetch && !rest.quick && !rest.excludeBatchId && batch.status === "ok") {
    void prefetchOccasions(user.id, { ...rest, weather, attendees }, likelyOccasions(user.id, rest.occasion));
  }
  return json({ batch }, batch.status === "ok" ? 201 : 200);
});
