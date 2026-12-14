import { connection } from "next/server";
import { ApiError, DateStr, json, route } from "@/lib/stylist/http";
import { getAgenda } from "@/lib/calendar";
import { getPlannedLooks } from "@/lib/calendar/planning";

/** GET /api/calendar/agenda?from=YYYY-MM-DD&days=14 → { days: DayContext[], planned: { [eventId]: LookDTO } } */
export const GET = route(async (req, user) => {
  await connection();
  const sp = new URL(req.url).searchParams;
  const from = DateStr.safeParse(sp.get("from"));
  if (!from.success) throw new ApiError(400, "from must be YYYY-MM-DD");
  const days = Math.min(31, Math.max(1, Number(sp.get("days")) || 14));
  const agenda = getAgenda(user.id, from.data, days);
  const planned = getPlannedLooks(user.id, [...new Set(agenda.flatMap((d) => d.events.map((e) => e.id)))]);
  return json({ days: agenda, planned });
});
