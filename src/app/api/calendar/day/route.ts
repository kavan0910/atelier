import { connection } from "next/server";
import { ApiError, DateStr, json, route } from "@/lib/stylist/http";
import { getDayContext } from "@/lib/calendar";

/** GET /api/calendar/day?date=YYYY-MM-DD → DayContext { events, primaryOccasion, primaryEventId, attendees } (for Today). */
export const GET = route(async (req, user) => {
  await connection();
  const d = DateStr.safeParse(new URL(req.url).searchParams.get("date"));
  if (!d.success) throw new ApiError(400, "date must be YYYY-MM-DD");
  return json({ day: getDayContext(user.id, d.data) });
});
