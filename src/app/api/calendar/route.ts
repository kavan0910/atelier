import { connection } from "next/server";
import { z } from "zod";
import { ApiError, body, json, route } from "@/lib/stylist/http";
import { addCalendar, CalendarError, listCalendars } from "@/lib/calendar";

/** GET /api/calendar → { calendars } (URLs masked). */
export const GET = route(async (_req, user) => {
  await connection();
  return json({ calendars: listCalendars(user.id) });
});

const AddSchema = z.object({ url: z.string().trim().min(1).max(2048), label: z.string().max(60).optional() });

/** POST /api/calendar { url, label? } → validates (https/webcal, SSRF-safe), stores, syncs now. */
export const POST = route(async (req, user) => {
  const input = await body(req, AddSchema);
  try {
    const r = await addCalendar(user.id, input);
    return json(r, 201);
  } catch (e) {
    if (e instanceof CalendarError) throw new ApiError(e.status, e.message);
    throw e;
  }
});
