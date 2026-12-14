import { z } from "zod";
import { handler, HttpError, readJson } from "@/lib/wardrobe/http";
import { addFragrance, FragranceInputError, listFragrances, removeFragrance } from "@/lib/fragrance/service";
import { withAiUser } from "@/lib/ai/usage";

const Add = z.object({ name: z.string().min(1).max(120), brand: z.string().max(80).nullable().optional() });

/** GET /api/fragrances → { fragrances } (the perfumes you own). */
export const GET = handler(async (_req, user) => Response.json({ fragrances: listFragrances(user.id) }, { headers: { "cache-control": "no-store" } }));

/** POST { name, brand? } → { fragrances }. The AI sorts it into a scent family once. */
export const POST = handler(async (req, user) => {
  const input = await readJson(req, Add);
  try {
    const fragrances = await withAiUser(user.id, () => addFragrance(user.id, input));
    return Response.json({ fragrances }, { status: 201 });
  } catch (e) {
    if (e instanceof FragranceInputError) throw new HttpError(422, e.message);
    throw e;
  }
});

/** DELETE ?id=… → { fragrances }. */
export const DELETE = handler(async (req, user) => {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) throw new HttpError(400, "id is required");
  return Response.json({ fragrances: removeFragrance(user.id, id) });
});
