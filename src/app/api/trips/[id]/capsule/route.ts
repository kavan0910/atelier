import { ApiError, json, route } from "@/lib/stylist/http";
import { generateCapsule, TripError } from "@/lib/packing";

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/trips/:id/capsule → forecast + capsule (+ AI notes when configured); stored in trips.plan. */
export const POST = route<Ctx>(async (_req, user, ctx) => {
  const { id } = await ctx.params;
  try {
    return json(await generateCapsule(user.id, id), 201);
  } catch (e) {
    if (e instanceof TripError) throw new ApiError(e.status, e.message);
    throw e;
  }
});
