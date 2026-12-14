import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";

/**
 * <Card tone="wall|sunken" pad="none|sm|md|lg" interactive>…</Card>
 * Use sparingly: the studio mostly separates things with space and hairlines, not boxes. A Card is for a
 * self-contained panel (a form group, a settings block). Hairline border, no shadow.
 * - wall (default): surface.  sunken: surface-2, for quiet asides.
 * - `interactive`: pressable (pointer-down feedback, border darkens on hover).
 * Legacy tones (screens not yet redesigned): paper → sunken, raised → wall, ink → wall-2, emerald → accent-edged wall.
 */
export function Card({
  tone = "wall",
  pad = "md",
  interactive,
  className,
  children,
  ...rest
}: {
  tone?: "wall" | "sunken" | "paper" | "raised" | "ink" | "emerald";
  pad?: "none" | "sm" | "md" | "lg";
  interactive?: boolean;
  children?: ReactNode;
} & HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      {...rest}
      className={cn(
        "relative rounded-panel border text-ink",
        (tone === "wall" || tone === "raised") && "border-line bg-surface",
        (tone === "sunken" || tone === "paper") && "border-line bg-surface-2",
        tone === "ink" && "border-line bg-surface-2",
        tone === "emerald" && "border-ink bg-surface",
        pad === "sm" && "p-3",
        pad === "md" && "p-5",
        pad === "lg" && "p-6 md:p-8",
        interactive &&
          "cursor-pointer transition-[transform,border-color] duration-[var(--dur-quick)] ease-[var(--ease)] hover:border-control active:scale-[0.99] active:duration-75",
        className,
      )}
    >
      {children}
    </div>
  );
}
