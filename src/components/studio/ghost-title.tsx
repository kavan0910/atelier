import type { ElementType, ReactNode } from "react";
import { cn } from "@/components/ui/cn";

/**
 * GhostTitle: the item's name set huge and heavy, with a faint oversized ghost of the same words behind it
 * (the product-page title). Sizes come from the container's width, so it never overflows, even at 360px:
 * long names wrap and break inside words only as a last resort.
 *
 *   <GhostTitle>Navy wool blazer</GhostTitle>
 *   <GhostTitle as="h1" ghost="Blazer" size="lg">Navy wool blazer</GhostTitle>
 *
 * - `ghost`: the text of the ghost (default: the title's last word, e.g. "Blazer"). Decorative; it sits behind the
 *   end of the title and bleeds off the right edge.
 * - `size`: "md" (default) or "lg" (one per screen, the hero).
 * - `align`: "start" (default) or "center".
 */
export function GhostTitle({
  children,
  ghost,
  as: Tag = "h1",
  size = "md",
  align = "start",
  className,
}: {
  children: ReactNode;
  ghost?: string;
  as?: ElementType;
  size?: "md" | "lg";
  align?: "start" | "center";
  className?: string;
}) {
  const ghostText = ghost ?? (typeof children === "string" ? children.trim().split(/\s+/).pop() : undefined);
  // cqi: % of the container's inline size. Clamped so short names don't become billboards.
  const main = size === "lg" ? "clamp(2.25rem, 13cqi, 6.5rem)" : "clamp(2rem, 10cqi, 4.5rem)";
  const back = size === "lg" ? "clamp(4rem, 26cqi, 14rem)" : "clamp(3.5rem, 21cqi, 10rem)";
  return (
    <div className={cn("relative isolate w-full [overflow-x:clip] [container-type:inline-size]", align === "center" && "text-center", className)}>
      {ghostText && (
        <span
          aria-hidden
          className={cn(
            "display pointer-events-none absolute -top-[0.22em] -z-10 block select-none whitespace-nowrap text-[var(--ghost)]",
            align === "center" ? "inset-x-0 text-center" : "-right-[0.08em] text-right",
          )}
          style={{ fontSize: back, lineHeight: 0.86, letterSpacing: "-0.03em" }}
        >
          {ghostText}
        </span>
      )}
      <Tag
        className="display relative m-0 text-ink [overflow-wrap:break-word] [hyphens:manual]"
        style={{ fontSize: main, lineHeight: 0.95, letterSpacing: "-0.025em" }}
      >
        {children}
      </Tag>
    </div>
  );
}
