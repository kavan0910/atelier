import { connection } from "next/server";
import { z } from "zod";
import { ApiError, body, json, route } from "@/lib/stylist/http";
import { deleteTrip, getTrip, TripError, TripInputSchema, updateTrip } from "@/lib/packing";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_req, user, ctx) => {
  await connection();
  const { id } = await ctx.params;
  const trip = getTrip(user.id, id);
  if (!trip) throw new ApiError(404, "Trip not found.");
  return json({ trip });
});

// `occasions` has .default([]) on create; zod 4 still applies it under .partial(), which turned every
// packing-tick PATCH into a "brief change" that wiped the capsule. Patches must leave it undefined.
const PatchSchema = TripInputSchema.partial().extend({
  occasions: TripInputSchema.shape.occasions.unwrap().optional(),
  packed: z.array(z.string().max(120)).max(300).optional(),
});

/** PATCH /api/trips/:id { destination?, startDate?, endDate?, occasions?, packed? } — brief changes clear the capsule. */
export const PATCH = route<Ctx>(async (req, user, ctx) => {
  const { id } = await ctx.params;
  const patch = await body(req, PatchSchema);
  try {
    return json({ trip: updateTrip(user.id, id, patch) });
  } catch (e) {
    if (e instanceof TripError) throw new ApiError(e.status, e.message);
    throw e;
  }
});

export const DELETE = route<Ctx>(async (_req, user, ctx) => {
  const { id } = await ctx.params;
  if (!deleteTrip(user.id, id)) throw new ApiError(404, "Trip not found.");
  return json({ ok: true });
});
