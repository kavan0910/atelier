import { after } from "next/server";
import { z } from "zod";
import { DateStr, ApiError, body, json, route } from "@/lib/stylist/http";
import { LookNotFoundError, recordFeedback, refreshTasteProfile } from "@/lib/stylist/taste";
import { recordWearContext } from "@/lib/calendar";

const FeedbackSchema = z.object({
  lookId: z.string().min(1).max(80),
  kind: z.enum(["up", "down", "skip", "wore"]),
  reason: z.string().max(500).optional().nullable(),
  /** Local date for "Wore it" (defaults to the look's date). */
  date: DateStr.optional(),
  /** Calendar event this look was worn to (seen-by memory). Without it, the day's matching event is used. */
  calendarEventId: z.string().max(300).optional(),
});

/** POST /api/feedback { lookId, kind: up|down|skip|wore, reason?, date? } */
export const POST = route(async (req, user) => {
  const input = await body(req, FeedbackSchema);
  let result;
  try {
    result = recordFeedback(user.id, input);
    // Seen-by memory: stamp the wear with the event's attendees so we don't repeat in front of them.
    if (input.kind === "wore") recordWearContext(user.id, { lookId: input.lookId, calendarEventId: input.calendarEventId });
  } catch (e) {
    if (e instanceof LookNotFoundError) throw new ApiError(404, e.message);
    throw e;
  }
  // Every ~5 events, rewrite the prose taste profile after the response is sent (skipped without a key).
  if (result.tasteRefreshDue) after(() => refreshTasteProfile(user.id).then(() => undefined));
  return json({ ok: true, ...result }, 201);
});
