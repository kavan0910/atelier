import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db/client";
import { generateLooks } from "@/lib/stylist/compose";
import { getDayContext } from "@/lib/calendar";
import { ApiError, body, json, route } from "@/lib/stylist/http";

const ReshuffleSchema = z.object({ batchId: z.string().min(1).max(80), occasion: z.string().trim().min(1).max(80).optional() });

/**
 * POST /api/looks/reshuffle { batchId } → a fresh batch for the same day/occasion/weather that avoids the
 * previous batch's looks. Each shown-then-reshuffled look counts as a "skip" only if the client sends one.
 */
export const POST = route(async (req, user) => {
  const { batchId, occasion } = await body(req, ReshuffleSchema);
  const prev = db
    .select({ context: schema.looks.context })
    .from(schema.looks)
    .where(and(eq(schema.looks.userId, user.id), eq(schema.looks.batchId, batchId)))
    .get();
  if (!prev) throw new ApiError(404, "Batch not found");
  const { date, location, weather } = prev.context;
  const batch = await generateLooks(user.id, {
    date,
    occasion: occasion ?? prev.context.occasion,
    location,
    weather,
    excludeBatchId: batchId,
    attendees: getDayContext(user.id, date).attendees,
  });
  return json({ batch }, batch.status === "ok" ? 201 : 200);
});
