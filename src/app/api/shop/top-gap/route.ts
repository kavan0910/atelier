import { handler } from "@/lib/wardrobe/http";
import { topGap } from "@/lib/money/gaps";

/** GET /api/shop/top-gap → { gap: GapDTO | null } — "the one piece that unlocks the most" (Today card). */
export const GET = handler(async (_req, user) => {
  return Response.json({ gap: await topGap(user.id) }, { headers: { "cache-control": "no-store" } });
});
