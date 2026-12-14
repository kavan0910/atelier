import { handler } from "@/lib/wardrobe/http";
import { getShopData } from "@/lib/money/shop";

/** GET /api/shop → ShopData (budgets, wishlist with tracked prices, gaps, insights). */
export const GET = handler(async (_req, user) => {
  return Response.json(await getShopData(user.id), { headers: { "cache-control": "no-store" } });
});
