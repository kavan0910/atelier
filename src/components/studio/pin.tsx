"use client";
import Link from "next/link";
import type { CSSProperties, MouseEventHandler, ReactNode } from "react";
import { cn } from "@/components/ui/cn";

/** Two-digit mono numeral: 1 → "1" (pins), pad for HUD use with `pad`. */
export const pinNumber = (n: number | string, pad = false) => (pad ? String(n).padStart(2, "0") : String(n));

/**
 * PinMark: the square numbered mark itself, no interaction. Use inside thumbnails (PinRow) and legends.
 * tone "photo" (default) is fixed white/black so it reads on any photograph in either theme; "ui" follows the theme.
 */
export function PinMark({ n, selected, tone = "photo", size = 24, className }: { n: number | string; selected?: boolean; tone?: "photo" | "ui"; size?: number; className?: string }) {
  const photo = tone === "photo";
  return (
    <span
      aria-hidden
      className={cn(
        "mono grid shrink-0 place-items-center rounded-pin text-[12px] font-medium leading-none transition-[background-color,color,box-shadow] duration-[var(--dur-quick)] ease-[var(--ease)]",
        photo
          ? selected
            ? "bg-on-pin text-pin shadow-[var(--pin-ring)]"
            : "bg-pin text-on-pin shadow-[var(--pin-shadow)]"
          : selected
            ? "bg-inverse text-on-inverse"
            : "bg-surface text-ink shadow-[inset_0_0_0_1px_var(--control)]",
        className,
      )}
      style={{ width: size, height: size }}
    >
      {n}
    </span>
  );
}

type PinProps = {
  /** The number shown (1-based, matches the PinRow). */
  n: number;
  /** Accessible name, e.g. "Grey merino crew". Announced as "1, Grey merino crew". */
  label: string;
  selected?: boolean;
  /** Position on the photo, in % of the positioned parent. Omit to place it yourself. */
  x?: number;
  y?: number;
  /** Show the name next to the pin when selected (default true). */
  showLabel?: boolean;
  tone?: "photo" | "ui";
  onClick?: MouseEventHandler<HTMLButtonElement>;
  href?: string;
  className?: string;
};

/**
 * Pin: the signature. A square numbered pin (mono numeral) on a garment in a photo, tied to the PinRow with the
 * same number. 24px mark, 44px hit area. Selected: the mark inverts, gains a soft ring and shows the name.
 *
 *   <div className="relative">
 *     <img … />
 *     <Pin n={1} label="Grey merino crew" x={50} y={34} selected={sel === 1} onClick={() => setSel(1)} />
 *   </div>
 *
 * A button (aria-pressed) with `onClick`, a link with `href`. The numeral is a tabular mono.
 */
export function Pin({ n, label, selected, x, y, showLabel = true, tone = "photo", onClick, href, className }: PinProps) {
  const placed = x != null && y != null;
  // Counter-scale inside a PushIn so the pin stays 24px while the camera zooms.
  const style: CSSProperties = { scale: "calc(1 / var(--push-scale, 1))", ...(placed ? { left: `${x}%`, top: `${y}%` } : null) };
  const cls = cn(
    "group/pin z-[3] grid size-11 place-items-center rounded-pin outline-offset-0",
    placed && "absolute -translate-x-1/2 -translate-y-1/2",
    className,
  );
  const inner: ReactNode = (
    <>
      <span className="transition-transform duration-[var(--dur-press)] ease-[var(--ease)] group-active/pin:scale-90">
        <PinMark n={n} selected={selected} tone={tone} />
      </span>
      {showLabel && (
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute left-[38px] top-1/2 -translate-y-1/2 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-medium leading-none",
            tone === "photo" ? "bg-pin/95 text-on-pin shadow-[var(--pin-shadow)]" : "bg-inverse text-on-inverse",
            "transition-[opacity,transform] duration-[var(--dur-quick)] ease-[var(--ease)]",
            selected ? "translate-x-0 opacity-100" : "-translate-x-1 opacity-0 group-hover/pin:translate-x-0 group-hover/pin:opacity-100",
          )}
        >
          {label}
        </span>
      )}
    </>
  );
  const name = `${n}, ${label}`;
  if (href)
    return (
      <Link href={href} aria-label={name} aria-current={selected ? "true" : undefined} className={cls} style={style}>
        {inner}
      </Link>
    );
  return (
    <button type="button" aria-label={name} aria-pressed={!!selected} onClick={onClick} className={cls} style={style}>
      {inner}
    </button>
  );
}
