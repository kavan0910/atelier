import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { handler, HttpError, readJson } from "@/lib/wardrobe/http";
import { clearFailures } from "@/lib/money/prices";

type Ctx = { params: Promise<{ id: string }> };

const PatchSchema = z
  .object({
    targetPrice: z.number().positive().max(1e9).nullable().optional(),
    priceTracking: z.boolean().optional(),
  })
  .refine((v) => v.targetPrice !== undefined || v.priceTracking !== undefined, "Nothing to update.");

/** PATCH /api/shop/items/:id { targetPrice?, priceTracking? } — wishlist tracking controls. */
export const PATCH = handler<Ctx>(async (req, user, ctx) => {
  const { id } = await ctx.params;
  const body = await readJson(req, PatchSchema);
  const where = and(eq(schema.items.userId, user.id), eq(schema.items.id, id));
  const item = db.select().from(schema.items).where(where).get();
  if (!item) throw new HttpError(404, "Item not found.");
  const set: Partial<typeof schema.items.$inferInsert> = {};
  if (body.targetPrice !== undefined) set.targetPrice = body.targetPrice;
  if (body.priceTracking !== undefined) set.priceTracking = body.priceTracking;
  db.update(schema.items).set(set).where(where).run();
  if (body.priceTracking) clearFailures(id);
  return Response.json({ ok: true });
});
