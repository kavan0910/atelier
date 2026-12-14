import { z } from "zod";
import { decodeEventId } from "@/lib/calendar/ids";
import { ApiError, body, json, route } from "@/lib/stylist/http";
import { CalendarError } from "@/lib/calendar";
import { woreForEvent } from "@/lib/calendar/planning";
import { LookNotFoundError } from "@/lib/stylist/taste";

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/calendar/events/:id/wore { lookId? } → log the wear with the event's attendees (seen-by). */
export const POST = route<Ctx>(async (req, user, ctx) => {
  const { id } = await ctx.params;
  const { lookId } = await body(req, z.object({ lookId: z.string().max(80).optional() }));
  try {
    return json(woreForEvent(user.id, decodeEventId(id), lookId), 201);
  } catch (e) {
    if (e instanceof CalendarError) throw new ApiError(e.status, e.message);
    if (e instanceof LookNotFoundError) throw new ApiError(404, e.message);
    throw e;
  }
});
