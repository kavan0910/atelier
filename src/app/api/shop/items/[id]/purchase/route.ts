import { z } from "zod";
import { handler, HttpError, readJson } from "@/lib/wardrobe/http";
import { markPurchased, PurchaseError } from "@/lib/money/budget";

type Ctx = { params: Promise<{ id: string }> };

const Schema = z.object({
  price: z.number().min(0).max(1e9),
  currency: z.string().regex(/^[A-Za-z]{3}$/),
  /** Local purchase date YYYY-MM-DD (default: now). */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** POST /api/shop/items/:id/purchase — wishlist → owned; counts against that month's budget. */
export const POST = handler<Ctx>(async (req, user, ctx) => {
  const { id } = await ctx.params;
  const body = await readJson(req, Schema);
  let at = Date.now();
  if (body.date) {
    const [y, m, d] = body.date.split("-").map(Number);
    at = new Date(y, m - 1, d, 12).getTime();
    if (at > Date.now() + 86_400_000) throw new HttpError(422, "Purchase date can't be in the future.");
  }
  try {
    const item = markPurchased(user.id, id, body.price, body.currency, at);
    return Response.json({ item });
  } catch (e) {
    if (e instanceof PurchaseError) throw new HttpError(e.message === "Item not found." ? 404 : 422, e.message);
    throw e;
  }
});
