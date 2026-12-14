import { Suspense } from "react";
import { connection } from "next/server";
import type { Metadata } from "next";
import { requireUser } from "@/lib/server/session";
import { withAiUser } from "@/lib/ai/provider";
import { getShopData } from "@/lib/money/shop";
import { listStoresData } from "@/lib/stores/service";
import { ShopScreen } from "@/components/shop/shop-screen";
import { Spinner } from "@/components/ui";

export const metadata: Metadata = { title: "Shop, Atelier" };

async function Shop() {
  await connection(); // synchronous SQLite + live FX: request-time only
  const user = await requireUser();
  // AI-backed parts (gap ideas, store picks status) use this account's keys only.
  const data = await withAiUser(user.id, () => getShopData(user.id));
  return <ShopScreen data={data} stores={withAiUser(user.id, () => listStoresData(user.id))} />;
}

export default function ShopPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-[1680px] px-4 pt-6 md:px-10 md:pt-10 xl:px-16">
          <h1 className="display mt-6 text-hero text-ink">Shop</h1>
          <p className="mt-3 text-body text-ink-3">Loading budgets, stores and wishlist</p>
          <div className="mt-12 grid place-items-center">
            <Spinner size={28} label="Loading shop" />
          </div>
        </main>
      }
    >
      <Shop />
    </Suspense>
  );
}
