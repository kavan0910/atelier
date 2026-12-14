import type { ElementType, ReactNode } from "react";
import { cn } from "@/components/ui/cn";

/**
 * @deprecated Use <HudLabel> (and <PinMark> for numbers) from "@/components/studio". Kept for unmigrated screens.
 *
 * Plaque: a small HUD label (mono, uppercase, 12px). `n` renders a two-digit mono numeral in a square, like a
 * pin ("02"), for real sequences only. `outline` (default) draws a hairline box; `outline={false}` is the plain voice.
 *
 *   <Plaque n={3} />            → [03]
 *   <Plaque>Waiting</Plaque>
 */
export function Plaque({
  n,
  children,
  outline = true,
  as: Tag = "span",
  className,
}: {
  n?: number | string;
  children?: ReactNode;
  outline?: boolean;
  as?: ElementType;
  className?: string;
}) {
  return (
    <Tag className={cn("plaque-text", outline && "plaque", !outline && "inline-flex items-center gap-[0.5em]", className)}>
      {n != null && (
        <span className="mono text-ink">
          <span className="sr-only">Step </span>
          {String(n).padStart(2, "0")}
        </span>
      )}
      {n != null && children != null && <span aria-hidden className="h-3 w-px bg-line-strong" />}
      {children}
    </Tag>
  );
}
