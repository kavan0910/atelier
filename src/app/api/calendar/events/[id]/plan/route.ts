import { z } from "zod";
import { decodeEventId } from "@/lib/calendar/ids";
import { ApiError, body, json, route } from "@/lib/stylist/http";
import { CalendarError } from "@/lib/calendar";
import { clearPlan, planLookForEvent } from "@/lib/calendar/planning";

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/calendar/events/:id/plan { lookId } → save that look as the event's planned outfit. */
export const POST = route<Ctx>(async (req, user, ctx) => {
  const { id } = await ctx.params;
  const { lookId } = await body(req, z.object({ lookId: z.string().min(1).max(80) }));
  try {
    return json({ look: planLookForEvent(user.id, decodeEventId(id), lookId) }, 201);
  } catch (e) {
    if (e instanceof CalendarError) throw new ApiError(e.status, e.message);
    throw e;
  }
});

/** DELETE /api/calendar/events/:id/plan → forget the planned outfit. */
export const DELETE = route<Ctx>(async (_req, user, ctx) => {
  const { id } = await ctx.params;
  clearPlan(user.id, decodeEventId(id));
  return json({ ok: true });
});
