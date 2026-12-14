"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { ShopData } from "@/lib/money/dto";
import type { StoresData } from "@/lib/stores/dto";
import { formatMoney } from "@/lib/money/currency";
import { PlusIcon } from "@/components/room";
import { HudLabel } from "@/components/studio";
import { Button, Chip, Sheet, cn } from "@/components/ui";
import { BudgetMeter } from "./budget-meter";
import { BudgetSettings } from "./budget-settings";
import { GapFeature } from "./gap-feature";
import { InsightsPanel } from "./insights-panel";
import { ProductView } from "./product-view";
import { StoreSection } from "./store-section";
import { WishlistCard, wishlistEntry } from "./wishlist-card";

type Tab = "wishlist" | "insights";
type Sort = "unlocks" | "drop" | "price";

const monthLabel = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString("en-CA", { month: "long", year: "numeric" });
};

/**
 * Shop, as a store that only stocks what suits you: budgets as plain figures, your stores with their picks as
 * product tiles, then the wishlist (tiles too) and the one piece your wardrobe is missing. Any tile opens the
 * product page. Insights is a second tab of figures and lists.
 */
export function ShopScreen({ data, stores }: { data: ShopData; stores?: StoresData }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("wishlist");
  const [sort, setSort] = useState<Sort>("unlocks");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const { budget, wishlist, gaps, insights, owned, rates, now } = data;

  const sorted = useMemo(() => {
    const arr = [...wishlist];
    if (sort === "unlocks") arr.sort((a, b) => Number(!!b.deal?.isDeal) - Number(!!a.deal?.isDeal) || b.unlocks - a.unlocks || a.name.localeCompare(b.name));
    if (sort === "drop") arr.sort((a, b) => (b.deal?.dropPct ?? -999) - (a.deal?.dropPct ?? -999));
    if (sort === "price") arr.sort((a, b) => (a.lastPrice ?? a.price ?? Infinity) - (b.lastPrice ?? b.price ?? Infinity));
    return arr;
  }, [wishlist, sort]);

  const deals = wishlist.filter((w) => w.deal && (w.deal.isDeal || (w.deal.dropPct ?? 0) >= 1)).length;
  const tracked = wishlist.filter((w) => w.sourceUrl && w.priceTracking).length;
  const paused = wishlist.filter((w) => w.failure?.paused).length;
  const targets = wishlist.filter((w) => w.targetPrice != null);
  const lowestTarget = [...targets].sort((a, b) => a.targetPrice! - b.targetPrice!)[0];
  const noBudgets = budget.mode === "separate" && budget.meters.every((m) => m.budget == null);

  return (
    <main className="mx-auto w-full max-w-[1680px] px-4 pb-[calc(var(--nav-h)+48px)] pt-6 md:px-10 md:pb-24 md:pt-10 xl:px-16">
      <header className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div>
          <HudLabel>{monthLabel(budget.month)}</HudLabel>
          <h1 className="display rise-in mt-2 text-hero text-ink">Shop</h1>
          <p className="mt-3 max-w-md text-body text-ink-2">Budgets, your stores, your wishlist and what your wardrobe is missing.</p>
        </div>

        <section aria-label="Monthly budgets" className="min-w-0 lg:min-w-[22rem]">
          <div className={cn("grid gap-x-10 gap-y-6", budget.meters.length > 1 && "sm:grid-cols-2")}>
            {budget.meters.map((m) => (
              <BudgetMeter key={m.currency} meter={m} label={budget.mode === "converted" ? `Monthly budget in ${m.currency}` : undefined} className="sm:min-w-[16rem]" />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
            {noBudgets && (
              <p className="m-0 text-[13px] text-ink-2">
                No budgets yet.{" "}
                <button type="button" className="inline-flex min-h-11 items-center text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink" onClick={() => setSettingsOpen(true)}>
                  Set monthly limits
                </button>{" "}
                so deal alerts only fire for what you can afford.
              </p>
            )}
            {!noBudgets && (
              <Button size="sm" variant="ghost" className="-ml-4" onClick={() => setSettingsOpen(true)}>
                Budgets and deals
              </Button>
            )}
          </div>
          {rates.warning && <p className="mono m-0 mt-1 text-[11px] text-ink-3">{rates.warning}</p>}
        </section>
      </header>

      {stores && <StoreSection initial={stores} />}

      <div role="tablist" aria-label="Shop sections" className="mt-16 flex gap-6 border-b border-line md:mt-20">
        {(["wishlist", "insights"] as const).map((t) => {
          const on = tab === t;
          return (
            <button
              key={t}
              role="tab"
              type="button"
              aria-selected={on}
              onClick={() => setTab(t)}
              className={cn(
                "relative -mb-px inline-flex min-h-12 items-center gap-2 border-b-2 text-subheading transition-colors duration-[var(--dur-quick)]",
                on ? "border-ink text-ink" : "border-transparent text-ink-3 hover:text-ink",
              )}
            >
              {t === "wishlist" ? (
                <>
                  Wishlist <span className="mono text-[13px] text-ink-3">{wishlist.length}</span>
                </>
              ) : (
                "Insights"
              )}
            </button>
          );
        })}
      </div>

      {tab === "wishlist" ? (
        <div role="tabpanel" aria-label="Wishlist" className="mt-10 grid grid-cols-1 gap-20">
          <section aria-label="Wishlist items">
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
              <div>
                <h2 className="display m-0 text-heading text-ink">Wishlist</h2>
                {wishlist.length > 0 && (
                  <p className="mono m-0 mt-2 text-[12px] text-ink-3">
                    {tracked} tracked, checked twice a day{paused ? `. ${paused} paused` : ""}
                    {deals ? `. ${deals} with a price drop` : ""}.
                    {deals === 0 && lowestTarget && ` Watching ${targets.length} target ${targets.length === 1 ? "price" : "prices"}, the lowest ${formatMoney(lowestTarget.targetPrice!, lowestTarget.currency ?? "CAD")}.`}
                  </p>
                )}
              </div>
              {wishlist.length > 0 && (
                <Button href="/add?mode=link&next=/shop" variant="primary" size="sm" icon={<PlusIcon size={18} />}>
                  Add a product link
                </Button>
              )}
            </div>
            {wishlist.length === 0 ? (
              <div className="mt-5 max-w-xl">
                <p className="text-body text-ink-2">Your wishlist is empty. Paste a product link and Atelier tracks the price twice a day, counts the looks it unlocks and tells you when it is a deal.</p>
                <Button href="/add?mode=link&next=/shop" variant="primary" className="mt-5" icon={<PlusIcon size={18} />}>
                  Add a product link
                </Button>
              </div>
            ) : (
              <>
                {sorted.length > 1 && (
                  <div className="no-scrollbar -mx-4 mt-5 flex items-center gap-2 overflow-x-auto px-4 py-1 md:mx-0 md:px-0" role="group" aria-label="Sort wishlist">
                    <span className="hud mr-1 shrink-0">Sort</span>
                    {([["unlocks", "Most looks"], ["drop", "Biggest drop"], ["price", "Lowest price"]] as const).map(([k, l]) => (
                      <Chip key={k} size="sm" selected={sort === k} onClick={() => setSort(k)}>
                        {l}
                      </Chip>
                    ))}
                  </div>
                )}
                <ul className="mt-6 grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-3 md:gap-x-5 lg:grid-cols-5 2xl:grid-cols-6">
                  {sorted.map((w, i) => (
                    <li key={w.id} className="min-w-0">
                      <WishlistCard entry={w} now={now} n={i + 1} eager={i < 4} onOpen={() => setOpenId(w.id)} />
                    </li>
                  ))}
                </ul>
                <ProductView label="Your wishlist" entries={sorted.map((w) => wishlistEntry(w, now))} openId={openId} onSelect={setOpenId} onClose={() => setOpenId(null)} />
              </>
            )}
          </section>

          {gaps.length > 0 && (
            <div className="border-t border-line pt-10">
              <GapFeature gaps={gaps} owned={owned} />
            </div>
          )}
        </div>
      ) : (
        <div role="tabpanel" aria-label="Insights" className="mt-10">
          <InsightsPanel insights={insights} owned={owned} />
        </div>
      )}

      <Sheet open={settingsOpen} onClose={() => setSettingsOpen(false)} side="right" title="Budgets and deals">
        <BudgetSettings initial={data.settings} onSaved={() => router.refresh()} />
      </Sheet>
    </main>
  );
}
