import { after } from "next/server";
import { z } from "zod";
import { handler, readJson } from "@/lib/wardrobe/http";
import { listStoresData, planUserRefresh, refreshStores } from "@/lib/stores/service";

const Body = z.object({ storeId: z.string().max(64).optional() });

/**
 * POST /api/shop/stores/refresh { storeId? } → { started, skipped, data }. "Find picks now": the search runs
 * after the response (it takes a minute); the client polls GET /api/shop/stores while a store is refreshing.
 */
export const POST = handler(async (req, user) => {
  const { storeId } = await readJson(req, Body);
  const data = listStoresData(user.id);
  // No early return without an AI key: stores with a Shopify catalogue are read for free (see refreshStores).
  const { plan } = planUserRefresh(user.id, { manual: true, storeId });
  if (plan.run.length) {
    after(async () => {
      await refreshStores(user.id, { manual: true, storeId });
    });
  }
  // Report the stores that are about to run as refreshing so the UI can show "Looking through …" at once.
  const started = new Set(plan.run);
  const shown = { ...data, stores: data.stores.map((s) => (started.has(s.id) ? { ...s, status: "refreshing" as const } : s)) };
  return Response.json({ started: plan.run, skipped: plan.skipped, data: shown }, { headers: { "cache-control": "no-store" } });
});
