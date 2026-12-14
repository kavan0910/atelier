"use client";
import Link from "next/link";
import type { MouseEventHandler, ReactNode } from "react";
import { cn } from "@/components/ui/cn";

/**
 * @deprecated No more hooks on cards. Returns nothing; kept so old imports compile.
 */
export function HangerWire(props: { active?: boolean; className?: string }) {
  void props;
  return null;
}

type Common = {
  /** Garment name, shown under the image. */
  name: ReactNode;
  /** One literal line: category, colour, material ("Shirt, linen"). */
  meta?: ReactNode;
  /** The garment image (an <img>/<Image> that fills its box) … */
  image?: ReactNode;
  /** … or a src for a plain <img>. Garment photos are the colour on screen; never tint them. */
  src?: string;
  alt?: string;
  /** Colour shown when there is no image. */
  swatch?: string;
  /** Selected: an ink frame. */
  selected?: boolean;
  /** sm for looks and dense rails, md (default) for the wardrobe. */
  size?: "sm" | "md";
  /** @deprecated Ignored (no hooks in the studio). */
  hook?: boolean;
  /** Small overlay in the image corner (e.g. a status label). */
  badge?: ReactNode;
  className?: string;
};

/**
 * @deprecated For new work use the studio pieces (`PinRow`, `FloatingProduct`, `HangerRail`). Kept with the same
 * props so unmigrated screens render in the studio style.
 *
 * HangerCard: one garment as a studio tile: the photo on the studio sweep (no box, no border), name and a mono
 * meta line under it. Selected: an ink frame. A Link with `href`, a button with `onClick`, otherwise a figure.
 */
export function HangerCard({
  name,
  meta,
  image,
  src,
  alt = "",
  swatch,
  selected,
  size = "md",
  badge,
  className,
  href,
  onClick,
  "aria-label": ariaLabel,
}: Common & { href?: string; onClick?: MouseEventHandler<HTMLButtonElement>; "aria-label"?: string }) {
  const body = (
    <>
      <span
        className={cn(
          "studio-stage relative block aspect-[4/5] overflow-hidden rounded-panel transition-shadow duration-[var(--dur-quick)]",
          selected ? "shadow-[inset_0_0_0_1.5px_var(--ink)]" : "shadow-[inset_0_0_0_1px_var(--line)]",
        )}
      >
        {image ??
          (src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt={alt} loading="lazy" decoding="async" className="size-full object-contain p-[6%]" />
          ) : (
            <span aria-hidden className="absolute inset-0 grid place-items-center">
              <span className="size-1/3 rounded-[2px] shadow-[inset_0_0_0_1px_var(--line-strong)]" style={{ background: swatch ?? "var(--surface-2)" }} />
            </span>
          ))}
        {badge && <span className="absolute left-2 top-2">{badge}</span>}
      </span>
      <span className={cn("block", size === "sm" ? "pt-1.5" : "pt-2")}>
        <span className={cn("block truncate text-ink", size === "sm" ? "text-[13px] leading-snug" : "text-small font-medium")}>{name}</span>
        {meta && <span className={cn("mt-0.5 block truncate text-ink-3", size === "sm" ? "text-[12px]" : "text-[13px]")}>{meta}</span>}
      </span>
    </>
  );
  const surface = cn(
    "relative block w-full text-left outline-offset-2",
    "transition-transform duration-[var(--dur-quick)] ease-[var(--ease)]",
    (href || onClick) && "cursor-pointer active:scale-[0.98] active:duration-75",
  );
  return (
    <div className={cn("relative", className)}>
      {href ? (
        <Link href={href} aria-label={ariaLabel} aria-current={selected ? "true" : undefined} className={surface}>
          {body}
        </Link>
      ) : onClick ? (
        <button type="button" onClick={onClick} aria-label={ariaLabel} aria-pressed={selected} className={surface}>
          {body}
        </button>
      ) : (
        <figure className={cn(surface, "m-0")} aria-label={ariaLabel}>
          {body}
        </figure>
      )}
    </div>
  );
}
