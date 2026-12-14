"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { WishlistEntry } from "@/lib/money/dto";
import { currencySymbol, formatMoney } from "@/lib/money/currency";
import { imageUrl } from "@/lib/wardrobe/constants";
import { Button, Chip, Sheet, buttonClass, cn, inputClass } from "@/components/ui";
import { checkPriceNow, patchTracking, purchaseItem } from "./api";
import { PriceLine } from "./price";
import { ProductTile, type ProductArt } from "./product-tile";
import type { ProductEntry } from "./product-view";
import { Sparkline } from "./sparkline";

function ago(ms: number, now: number): string {
  const h = Math.round((now - ms) / 3_600_000);
  if (h < 1) return "just now";
  if (h < 48) return `${h} ${h === 1 ? "hour" : "hours"} ago`;
  return `${Math.round(h / 24)} days ago`;
}

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Derived facts shared by the tile and the product page. */
function facts(entry: WishlistEntry, now: number) {
  const cur = entry.currency ?? "CAD";
  const current = entry.lastPrice ?? entry.price;
  const deal = entry.deal;
  const drop = deal?.dropPct != null && deal.dropPct >= 1 ? Math.round(deal.dropPct) : null;
  const was = entry.price != null && current != null && current < entry.price ? entry.price : deal?.reference != null && drop != null ? deal.reference : null;
  const name = entry.name || entry.category;
  const status = !entry.sourceUrl
    ? "No product link, so the price is not tracked"
    : !entry.priceTracking
      ? "Price tracking is off"
      : entry.failure?.paused
        ? "Paused. The store page could not be read"
        : entry.lastCheckedAt
          ? `Checked ${ago(entry.lastCheckedAt, now)}`
          : "Waiting for the first price check";
  return { cur, current, deal, drop, was, name, status };
}

export function wishlistArt(entry: WishlistEntry): ProductArt {
  const cut = imageUrl(entry.cutoutImage, 640);
  const photo = imageUrl(entry.originalImage, 640);
  // The cutout floats on the studio floor; if it's cut off at the bottom (a waist-up model shot), the store photo
  // fills the card instead (see useResolvedArt).
  return { src: cut ?? photo, cutout: !!cut, photo };
}

const looks = (n: number) => (n > 0 ? `Unlocks ${n} ${n === 1 ? "look" : "looks"}` : "Unlocks no new looks");

/** One wishlist piece as a product tile: photo on the studio surface, brand, name, price with any drop. */
export function WishlistCard({ entry, now, n, onOpen, eager }: { entry: WishlistEntry; now: number; n: number; onOpen: () => void; eager?: boolean }) {
  const { cur, current, deal, drop, was, name } = facts(entry, now);
  return (
    <ProductTile
      n={n}
      art={wishlistArt(entry)}
      name={name}
      brand={entry.brand}
      eager={eager}
      price={current == null ? <p className="mono m-0 text-[13px] text-ink-2">No price yet</p> : <PriceLine price={current} was={was} pct={drop} currency={cur} />}
      flag={deal?.isDeal ? "Deal" : drop != null ? `Down ${drop}%` : undefined}
      caption={looks(entry.unlocks)}
      onOpen={onOpen}
    />
  );
}

/** The product page content for a wishlist piece. */
export function wishlistEntry(entry: WishlistEntry, now: number): ProductEntry {
  const { cur, current, deal, drop, was, name, status } = facts(entry, now);
  const checks = entry.history;
  const lo = checks.length ? Math.min(...checks.map((p) => p.price)) : null;
  return {
    id: entry.id,
    name,
    brand: entry.brand,
    art: wishlistArt(entry),
    context: deal?.isDeal ? "Wishlist, a deal" : "Wishlist",
    price: current == null ? <p className="mono m-0 text-[20px] text-ink-2">No price yet</p> : <PriceLine price={current} was={was} pct={drop} currency={cur} size="lg" />,
    why: (
      <p className="m-0">
        {entry.unlocks > 0 ? `It goes with what you own: ${looks(entry.unlocks).toLowerCase()} you can't make today.` : "It doesn't add a look you can't already make. Worth a second thought."}
        {deal && !deal.isDeal && deal.triggers.length > 0 && deal.blockedBy.includes("budget") && " Over this month's budget."}
      </p>
    ),
    rows: [
      { label: "Price now", value: current != null ? formatMoney(current, cur) : "No price yet" },
      ...(was != null ? [{ label: "Was", value: formatMoney(was, cur), note: drop != null ? `down ${drop}%` : undefined }] : []),
      {
        label: "Price history",
        value: (
          <span className="inline-flex items-center gap-3">
            <Sparkline points={checks} target={entry.targetPrice} width={72} height={20} />
            {checks.length < 2 ? "Not enough checks yet" : `${checks.length} checks, low ${formatMoney(lo!, cur)}`}
          </span>
        ),
      },
      { label: "Target", value: entry.targetPrice != null ? formatMoney(entry.targetPrice, cur) : "None" },
      { label: "Goes with", value: entry.unlocks > 0 ? `${entry.unlocks} new ${entry.unlocks === 1 ? "look" : "looks"}` : "No new looks" },
      { label: "Tracking", value: status },
    ],
    actions: <WishlistActions key={entry.id} entry={entry} />,
    footer:
      entry.failure && entry.failure.failures > 0 ? (
        <p className="m-0 text-[13px] text-danger">
          {entry.failure.paused ? `Couldn't read the price ${entry.failure.failures} times. Trying again weekly.` : `Last check failed: ${entry.failure.lastError ?? "unknown error"}`}
        </p>
      ) : undefined,
  };
}

/** Bought it, target price, tracking and the store link for one wishlist piece. */
function WishlistActions({ entry }: { entry: WishlistEntry }) {
  const router = useRouter();
  const cur = entry.currency ?? "CAD";
  const current = entry.lastPrice ?? entry.price;
  const name = entry.name || entry.category;
  const [editingTarget, setEditingTarget] = useState(false);
  const [target, setTarget] = useState(entry.targetPrice != null ? String(entry.targetPrice) : "");
  const [busy, setBusy] = useState<null | "target" | "track" | "check" | "buy">(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [buyOpen, setBuyOpen] = useState(false);
  const [buyPrice, setBuyPrice] = useState(current != null ? String(current) : "");
  const [buyCur, setBuyCur] = useState(cur);
  const [buyDate, setBuyDate] = useState(todayIso);

  const run = async (kind: NonNullable<typeof busy>, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(kind);
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg(ok);
      router.refresh();
      return true;
    } catch (e) {
      setMsg((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const saveTarget = async () => {
    const n = target.trim() ? Number(target.replace(/[,\s]/g, "")) : null;
    if (n != null && !(n > 0)) return setMsg("Target must be a positive amount.");
    if (await run("target", () => patchTracking(entry.id, { targetPrice: n }))) setEditingTarget(false);
  };

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => setBuyOpen(true)}>
          Bought it
        </Button>
        {entry.sourceUrl && (
          <a href={entry.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className={buttonClass({ variant: "secondary" })}>
            Open store page<span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
        <Button variant="ghost" onClick={() => setEditingTarget((v) => !v)} aria-expanded={editingTarget}>
          {entry.targetPrice != null ? `Target ${formatMoney(entry.targetPrice, cur)}` : "Set a target"}
        </Button>
      </div>
      {editingTarget && (
        <form
          className="mt-3 flex max-w-sm items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void saveTarget();
          }}
        >
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Target price for {name}</span>
            <span aria-hidden className="mono pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-[13px] text-ink-3">
              {currencySymbol(cur)}
            </span>
            <input autoFocus inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Target" className={inputClass("mono pl-10")} />
          </label>
          <Button type="submit" loading={busy === "target"}>
            Save
          </Button>
        </form>
      )}
      {entry.sourceUrl && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Chip size="sm" selected={entry.priceTracking} disabled={busy === "track"} onClick={() => run("track", () => patchTracking(entry.id, { priceTracking: !entry.priceTracking }))}>
            {entry.priceTracking ? "Tracking" : "Track price"}
          </Chip>
          <Chip
            size="sm"
            disabled={busy === "check"}
            onClick={() =>
              run(
                "check",
                async () => {
                  const r = await checkPriceNow(entry.id);
                  if (!r.ok) throw new Error(r.error ?? "Couldn't check the price.");
                },
                "Price updated",
              )
            }
          >
            {busy === "check" ? "Checking" : "Check now"}
          </Chip>
        </div>
      )}
      {msg && (
        <p aria-live="polite" className="mt-3 text-[13px] text-ink-2">
          {msg}
        </p>
      )}

      <Sheet open={buyOpen} onClose={() => setBuyOpen(false)} title={`Bought ${name}?`} description="It moves to your wardrobe and counts against this month's budget.">
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const p = Number(buyPrice.replace(/[,\s]/g, ""));
            if (!Number.isFinite(p) || p < 0) return setMsg("Enter the price you paid.");
            if (await run("buy", () => purchaseItem(entry.id, { price: p, currency: buyCur, date: buyDate }))) setBuyOpen(false);
          }}
        >
          <div className="grid grid-cols-[1fr_auto] gap-3">
            <label className="grid gap-1.5">
              <span className="hud text-ink-2">Price paid</span>
              <input inputMode="decimal" value={buyPrice} onChange={(e) => setBuyPrice(e.target.value)} className={inputClass("mono")} required />
            </label>
            <div className="grid gap-1.5">
              <span className="hud text-ink-2">Currency</span>
              <div className="flex h-12 items-center gap-1.5">
                {Array.from(new Set(["CAD", "INR", cur])).map((c) => (
                  <Chip key={c} size="sm" selected={buyCur === c} onClick={() => setBuyCur(c)}>
                    {c}
                  </Chip>
                ))}
              </div>
            </div>
          </div>
          <label className="grid gap-1.5">
            <span className="hud text-ink-2">Date</span>
            <input type="date" value={buyDate} max={todayIso()} onChange={(e) => setBuyDate(e.target.value)} className={cn(inputClass("mono"))} required />
          </label>
          {msg && busy === null && (
            <p role="alert" className="text-[13px] text-danger">
              {msg}
            </p>
          )}
          <Button type="submit" block loading={busy === "buy"}>
            Move to wardrobe
          </Button>
        </form>
      </Sheet>
    </div>
  );
}
