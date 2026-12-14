import { Suspense } from "react";
import { connection } from "next/server";
import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { requireUser } from "@/lib/server/session";
import { db, schema } from "@/lib/db/client";
import { listItems } from "@/lib/wardrobe/queries";
import { WardrobeScreen } from "@/components/wardrobe/wardrobe-screen";
import { WardrobeLoading } from "@/components/wardrobe/wardrobe-loading";
import { listFragrances } from "@/lib/fragrance/service";
import { getPrefs, perfumeCap } from "@/lib/fragrance/recommend";

export const metadata: Metadata = { title: "Wardrobe, Atelier" };

/** For each piece, the pieces it was worn with most often (from the last 400 wears), best first, up to 8. */
function wornWith(userId: string): Record<string, string[]> {
  const rows = db.select({ itemIds: schema.wears.itemIds }).from(schema.wears).where(eq(schema.wears.userId, userId)).orderBy(desc(schema.wears.wornOn)).limit(400).all();
  const counts = new Map<string, Map<string, number>>();
  for (const { itemIds } of rows)
    for (const a of itemIds)
      for (const b of itemIds) {
        if (a === b) continue;
        const m = counts.get(a) ?? new Map<string, number>();
        m.set(b, (m.get(b) ?? 0) + 1);
        counts.set(a, m);
      }
  return Object.fromEntries(
    [...counts].map(([id, m]) => [
      id,
      [...m]
        .sort((x, y) => y[1] - x[1])
        .slice(0, 8)
        .map(([other]) => other),
    ]),
  );
}

async function Wardrobe() {
  await connection(); // better-sqlite3 is synchronous: keep these reads out of prerendering
  const user = await requireUser();
  const items = listItems(user.id, { status: ["owned", "wishlist", "archived"] });
  const prefs = getPrefs(user.id);
  return <WardrobeScreen initial={items} wornWith={wornWith(user.id)} perfumes={{ owned: listFragrances(user.id), prefs, cap: perfumeCap(user.id, prefs) }} />;
}

export default function WardrobePage() {
  return (
    <Suspense fallback={<WardrobeLoading />}>
      <Wardrobe />
    </Suspense>
  );
}
