import { z } from "zod";
import { decodeEventId } from "@/lib/calendar/ids";
import { ApiError, body, json, route } from "@/lib/stylist/http";
import { CalendarError } from "@/lib/calendar";
import { generateLooksForEvent } from "@/lib/calendar/planning";

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/calendar/events/:id/looks { excludeBatchId? } → three looks for that event (date, occasion, seen-by). */
export const POST = route<Ctx>(async (req, user, ctx) => {
  const { id } = await ctx.params;
  const input = await body(req, z.object({ excludeBatchId: z.string().max(80).optional() }));
  try {
    const batch = await generateLooksForEvent(user.id, decodeEventId(id), input);
    return json({ batch }, batch.status === "ok" ? 201 : 200);
  } catch (e) {
    if (e instanceof CalendarError) throw new ApiError(e.status, e.message);
    throw e;
  }
});
