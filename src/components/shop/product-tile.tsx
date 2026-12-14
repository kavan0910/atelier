"use client";
/* eslint-disable @next/next/no-img-element -- store photos are remote and user files come from an authenticated route */
import { useEffect, useState, type ReactNode } from "react";
import { FloatingProduct } from "@/components/studio";
import { cn } from "@/components/ui";

/**
 * What a product shows on the studio surface: a cutout floats, a full photo fills, a drawing stands in. `photo` is the
 * original store photo behind a cutout, used instead when the cutout turns out to be cut off at the bottom.
 */
export type ProductArt = { src: string | null; cutout: boolean; drawing?: boolean; alt?: string; photo?: string | null };

const croppedMemo = new Map<string, boolean>();

/**
 * Is this cutout cut off at the bottom (a model photographed from the waist up)? Such a cutout can't float on the
 * studio floor: it would hang in the air with a hard edge. Checked once per image from its bottom row of pixels.
 */
function isCroppedCutout(src: string): Promise<boolean> {
  if (croppedMemo.has(src)) return Promise.resolve(croppedMemo.get(src)!);
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      try {
        const w = 96;
        const h = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * w));
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const g = c.getContext("2d", { willReadFrequently: true })!;
        g.drawImage(img, 0, 0, w, h);
        const row = g.getImageData(0, h - 2, w, 1).data;
        let solid = 0;
        for (let i = 3; i < row.length; i += 4) if (row[i] > 200) solid++;
        // A garment standing on its hem touches the bottom over a few pixels; a cut-off body spans a wide stretch.
        const cropped = solid / w > 0.18;
        croppedMemo.set(src, cropped);
        resolve(cropped);
      } catch {
        resolve(false); // unreadable (another site's photo): leave it as it is
      }
    };
    img.onerror = () => resolve(false);
    img.src = src;
  });
}

/** The art to show: a cut-off cutout gives way to its store photo (filling the frame), or fills the frame itself. */
export function useResolvedArt(art: ProductArt): ProductArt {
  const [cropped, setCropped] = useState(() => (art.cutout && art.src ? croppedMemo.get(art.src) ?? false : false));
  useEffect(() => {
    if (!art.cutout || !art.src || art.drawing || !art.src.startsWith("/")) return;
    let live = true;
    void isCroppedCutout(art.src).then((c) => live && setCropped(c));
    return () => {
      live = false;
    };
  }, [art.cutout, art.src, art.drawing]);
  if (!cropped) return art;
  return { ...art, src: art.photo ?? art.src, cutout: false };
}

/** The product itself on the studio surface. Shared by the tile and the product page. */
export function ProductArtwork({ art, eager, className }: { art: ProductArt; eager?: boolean; className?: string }) {
  if (!art.src) return <span aria-hidden className={cn("block size-full", className)} />;
  if (art.cutout || art.drawing) {
    return (
      <FloatingProduct className={cn("w-full", className)} lift={5}>
        <img
          src={art.src}
          alt={art.alt ?? ""}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          className={cn("size-full select-none object-contain", art.drawing && "opacity-90")}
        />
      </FloatingProduct>
    );
  }
  return (
    <img
      src={art.src}
      alt={art.alt ?? ""}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      draggable={false}
      referrerPolicy="no-referrer"
      className={cn("size-full select-none rounded-[6px] object-cover object-top", className)}
    />
  );
}

/**
 * One product in a store grid: the piece on the studio surface, then brand, name and price, the way a fashion
 * store lists it. The whole tile opens the product page. `n` prints the two-digit position as a HUD numeral,
 * `flag` is a short word in the corner ("Deal", "Down 17%", "Not verified").
 */
export function ProductTile({
  n,
  art: givenArt,
  name,
  brand,
  price,
  flag,
  caption,
  onOpen,
  eager,
  className,
}: {
  n: number;
  art: ProductArt;
  name: string;
  brand?: string | null;
  price: ReactNode;
  flag?: string;
  /** Small line under the price ("Unlocks 12 looks"). */
  caption?: ReactNode;
  onOpen: () => void;
  eager?: boolean;
  className?: string;
}) {
  const art = useResolvedArt(givenArt); // the art actually shown
  return (
    <article aria-label={name} className={cn("group min-w-0", className)}>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open ${name}`}
        className="studio-stage relative block aspect-[4/5] w-full overflow-hidden rounded-panel outline-offset-2"
      >
        <span className="hud absolute left-3 top-3 z-[2]">{String(n).padStart(2, "0")}</span>
        {flag && <span className="mono absolute right-3 top-3 z-[2] rounded-pin bg-inverse px-1.5 py-0.5 text-[11px] text-on-inverse">{flag}</span>}
        {art.cutout || art.drawing ? (
          <span className="absolute inset-0 grid place-items-center px-[10%] pb-[4%] pt-[10%] transition-transform duration-[var(--dur-move)] ease-[var(--ease)] motion-reduce:transition-none [@media(hover:hover)]:group-hover:-translate-y-1.5">
            <ProductArtwork art={art} eager={eager} className="max-h-full" />
          </span>
        ) : (
          // A full store photo fills the card edge to edge and is clipped by the card's own corners (never laid out at
          // its natural height, which pushed it down and out of the card).
          <ProductArtwork
            art={art}
            eager={eager}
            className="absolute inset-0 rounded-none transition-transform duration-[var(--dur-slow,600ms)] ease-[var(--ease)] motion-reduce:transition-none [@media(hover:hover)]:group-hover:scale-[1.03]"
          />
        )}
        {art.drawing && <span className="hud absolute inset-x-0 bottom-2.5 z-[2] text-center normal-case tracking-normal">Drawing, no store photo</span>}
      </button>
      <div className="mt-3 px-0.5">
        {brand && <p className="hud m-0 truncate">{brand}</p>}
        <p className="m-0 mt-0.5 truncate text-small font-medium text-ink">{name}</p>
        <div className="mt-1">{price}</div>
        {caption && <p className="m-0 mt-1 text-[13px] text-ink-3">{caption}</p>}
      </div>
    </article>
  );
}
