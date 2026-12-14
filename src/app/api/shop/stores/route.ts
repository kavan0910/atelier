import { z } from "zod";
import { handler, HttpError, readJson } from "@/lib/wardrobe/http";
import { addStore, listStoresData, StoreInputError } from "@/lib/stores/service";

const Body = z.object({ input: z.string().min(1).max(200), kind: z.enum(["clothing", "fragrance", "caps"]).optional() });

/** GET /api/shop/stores → StoresData (stores, their picks, suggestions, AI status). */
export const GET = handler(async (_req, user) => {
  return Response.json(listStoresData(user.id), { headers: { "cache-control": "no-store" } });
});

/** POST /api/shop/stores { input: "Myntra" | "myntra.com" | url, kind? } → StoresData. Nothing is searched yet. kind: a clothing store (default) or a fragrance / caps site. */
export const POST = handler(async (req, user) => {
  const { input, kind } = await readJson(req, Body);
  try {
    await addStore(user.id, input, kind);
  } catch (e) {
    if (e instanceof StoreInputError) throw new HttpError(422, e.message);
    throw e;
  }
  return Response.json(listStoresData(user.id), { status: 201, headers: { "cache-control": "no-store" } });
});
