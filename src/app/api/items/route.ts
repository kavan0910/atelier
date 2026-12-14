import { handler, readJson } from "@/lib/wardrobe/http";
import { createItem, listItems } from "@/lib/wardrobe/queries";
import { ItemCreateSchema } from "@/lib/wardrobe/schemas";
import { isCategoryGroup } from "@/lib/wardrobe/constants";
import type { ItemFilters } from "@/lib/wardrobe/filters";
import type { ItemStatus, LaundryState } from "@/lib/db/schema";

const STATUSES = new Set(["pending_review", "owned", "wishlist", "archived"]);
const LAUNDRY = new Set(["clean", "worn", "laundry"]);

/** GET /api/items?status=owned,wishlist&group=top&color=navy&occasion=work&season=summer&laundry=clean&q=linen */
export const GET = handler(async (req, user) => {
  const sp = new URL(req.url).searchParams;
  const list = (k: string) => sp.get(k)?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
  const filters: ItemFilters = {
    status: list("status").filter((s): s is ItemStatus => STATUSES.has(s)),
    categoryGroup: list("group").filter(isCategoryGroup),
    laundry: list("laundry").filter((s): s is LaundryState => LAUNDRY.has(s)),
    color: sp.get("color") ?? undefined,
    occasion: sp.get("occasion") ?? undefined,
    season: sp.get("season") ?? undefined,
    q: sp.get("q") ?? undefined,
  };
  if (!(filters.status as ItemStatus[]).length) delete filters.status;
  return Response.json({ items: listItems(user.id, filters) }, { headers: { "cache-control": "no-store" } });
});

/** POST /api/items — manual entry (no photo), e.g. the product-link fallback. */
export const POST = handler(async (req, user) => {
  const input = await readJson(req, ItemCreateSchema);
  const item = createItem(user.id, { ...input, status: input.status ?? "pending_review" });
  return Response.json({ item }, { status: 201 });
});
