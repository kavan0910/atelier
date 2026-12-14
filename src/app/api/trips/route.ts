import { connection } from "next/server";
import { ApiError, body, json, route } from "@/lib/stylist/http";
import { createTrip, listTrips, TripError, TripInputSchema } from "@/lib/packing";

/** GET /api/trips → { trips } */
export const GET = route(async (_req, user) => {
  await connection();
  return json({ trips: listTrips(user.id) });
});

/** POST /api/trips { destination, startDate, endDate, occasions[] (one per day) } → { trip } (call /capsule next). */
export const POST = route(async (req, user) => {
  const input = await body(req, TripInputSchema);
  try {
    return json({ trip: createTrip(user.id, input) }, 201);
  } catch (e) {
    if (e instanceof TripError) throw new ApiError(e.status, e.message);
    throw e;
  }
});
