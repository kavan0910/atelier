"use client";
import type { ReactNode } from "react";
import type { PickDTO } from "@/lib/stores/dto";
import { formatMoney } from "@/lib/money/currency";
import { imageUrl } from "@/lib/wardrobe/constants";
import { pickArtUrl } from "@/lib/stores/art";
import { Button, buttonClass } from "@/components/ui";
import { PriceLine } from "./price";
import { ProductTile, type ProductArt } from "./product-tile";
import type { ProductEntry } from "./product-view";
import { Sparkline } from "./sparkline";

const discounted = (p: PickDTO) => p.mrp != null && p.price != null && p.discountPct != null && p.discountPct >= 5;

/** The photo for a pick: demo cutouts float, store photos fill, and a blocked store gets a drawing. */
export function pickArt(pick: PickDTO): ProductArt {
  const src = imageUrl(pick.image);
  if (src) return { src, cutout: src.startsWith("/demo/") };
  return { src: pickArtUrl(pick), cutout: false, drawing: true };
}

function pickPrice(pick: PickDTO, size: "md" | "lg" = "md") {
  const cur = pick.currency ?? "CAD";
  return discounted(pick) ? (
    <PriceLine price={pick.price} was={pick.mrp} pct={pick.discountPct} pctWord="off" currency={cur} size={size} note={pick.priceVerified ? undefined : "Not verified"} />
  ) : (
    <PriceLine price={pick.price} currency={cur} size={size} note={pick.priceVerified ? undefined : "Not verified"} />
  );
}

/** One pick from a store as a product tile. Opens the product page. */
export function PickCard({ pick, n, onOpen }: { pick: PickDTO; n: number; onOpen: () => void }) {
  return (
    <ProductTile
      n={n}
      art={pickArt(pick)}
      name={pick.name}
      brand={pick.brand}
      price={pickPrice(pick)}
      flag={discounted(pick) ? `${pick.discountPct}% off` : undefined}
      onOpen={onOpen}
    />
  );
}

function historyLine(points: { price: number }[], cur: string): string {
  if (points.length < 2) return "First seen at this price";
  const lo = Math.min(...points.map((p) => p.price));
  const hi = Math.max(...points.map((p) => p.price));
  return `${points.length} checks, ${formatMoney(lo, cur)} to ${formatMoney(hi, cur)}`;
}

/** The product page content for a pick: price history, why it suits you, and the three actions. */
export function pickEntry({
  pick,
  storeName,
  busy,
  onWishlist,
  onDismiss,
  footer,
}: {
  pick: PickDTO;
  storeName: string;
  busy: null | "wishlist" | "dismiss";
  onWishlist: () => void;
  onDismiss: () => void;
  footer?: ReactNode;
}): ProductEntry {
  const cur = pick.currency ?? "CAD";
  const kind = pick.category ? pick.category.charAt(0).toUpperCase() + pick.category.slice(1) : "Piece";
  return {
    id: pick.id,
    name: pick.name,
    brand: pick.brand,
    art: pickArt(pick),
    context: storeName,
    price: pickPrice(pick, "lg"),
    why: <p className="m-0">{pick.reason}</p>,
    rows: [
      { label: "Price", value: pick.price != null ? formatMoney(pick.price, cur) : "Not listed", note: pick.priceVerified ? undefined : "not verified" },
      ...(discounted(pick) ? [{ label: "Store price before", value: formatMoney(pick.mrp!, cur) }] : []),
      {
        label: "Price history",
        value: (
          <span className="inline-flex items-center gap-3">
            <Sparkline points={pick.history} width={72} height={20} />
            {historyLine(pick.history, cur)}
          </span>
        ),
      },
      { label: "Kind", value: kind },
      ...(pick.colors.length ? [{ label: "Colour", value: pick.colors.map((c) => c.name).join(", ") }] : []),
      { label: "Store", value: storeName },
    ],
    actions: (
      <>
        <Button variant="primary" loading={busy === "wishlist"} disabled={busy != null} onClick={onWishlist}>
          Add to wishlist
        </Button>
        <a href={pick.url} target="_blank" rel="noopener noreferrer nofollow" className={buttonClass({ variant: "secondary" })}>
          Open store page<span className="sr-only"> on {storeName} (opens in a new tab)</span>
        </a>
        <Button variant="ghost" disabled={busy != null} onClick={onDismiss} aria-label={`Not for me: ${pick.name}`}>
          Not for me
        </Button>
      </>
    ),
    footer,
  };
}
