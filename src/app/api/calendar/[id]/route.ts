import { z } from "zod";
import { ApiError, body, json, route } from "@/lib/stylist/http";
import { listCalendars, removeCalendar, renameCalendar, syncCalendar } from "@/lib/calendar";

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/calendar/:id → sync now. */
export const POST = route<Ctx>(async (_req, user, ctx) => {
  const { id } = await ctx.params;
  const r = await syncCalendar(user.id, id);
  if (!r.ok && r.error === "Calendar not found.") throw new ApiError(404, r.error);
  return json({ sync: r, calendar: listCalendars(user.id).find((c) => c.id === id) ?? null });
});

/** PATCH /api/calendar/:id { label } */
export const PATCH = route<Ctx>(async (req, user, ctx) => {
  const { id } = await ctx.params;
  const { label } = await body(req, z.object({ label: z.string().max(60) }));
  if (!renameCalendar(user.id, id, label)) throw new ApiError(404, "Calendar not found.");
  return json({ ok: true });
});

/** DELETE /api/calendar/:id → removes the subscription and its events. */
export const DELETE = route<Ctx>(async (_req, user, ctx) => {
  const { id } = await ctx.params;
  if (!removeCalendar(user.id, id)) throw new ApiError(404, "Calendar not found.");
  return json({ ok: true });
});
