import { z } from "zod";
import { decodeEventId } from "@/lib/calendar/ids";
import { ApiError, body, json, route } from "@/lib/stylist/http";
import { CalendarError, setOccasionOverride } from "@/lib/calendar";
import { OCCASION_KEYS } from "@/lib/calendar/occasion";

type Ctx = { params: Promise<{ id: string }> };

/** PATCH /api/calendar/events/:id { occasion: OccasionKey | null } → set/clear the user's override. */
export const PATCH = route<Ctx>(async (req, user, ctx) => {
  const { id } = await ctx.params;
  const { occasion } = await body(req, z.object({ occasion: z.enum(OCCASION_KEYS).nullable() }));
  try {
    const event = setOccasionOverride(user.id, decodeEventId(id), occasion);
    if (!event) throw new ApiError(404, "Event not found.");
    return json({ event });
  } catch (e) {
    if (e instanceof CalendarError) throw new ApiError(e.status, e.message);
    throw e;
  }
});
