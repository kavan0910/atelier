import { z } from "zod";
import { handler, readJson } from "@/lib/wardrobe/http";
import { withAiUser } from "@/lib/ai/usage";
import { dismissRec, recommendPerfumes } from "@/lib/fragrance/recommend";

/** GET /api/fragrances/recommendations → perfumes to try (cached for 3 days per collection, taste and budget). */
export const GET = handler(async (_req, user) => {
  const recs = await withAiUser(user.id, () => recommendPerfumes(user.id));
  return Response.json(recs, { headers: { "cache-control": "no-store" } });
});

const Post = z.discriminatedUnion("action", [
  z.object({ action: z.literal("refresh") }),
  z.object({ action: z.literal("dismiss"), name: z.string().min(1).max(120), brand: z.string().max(80).nullable() }),
]);

/** POST { action: "refresh" } asks again; { action: "dismiss", name, brand } never suggests it again. */
export const POST = handler(async (req, user) => {
  const body = await readJson(req, Post);
  if (body.action === "dismiss") dismissRec(user.id, body.name, body.brand);
  const recs = await withAiUser(user.id, () => recommendPerfumes(user.id, { fresh: body.action === "refresh" }));
  return Response.json(recs);
});
