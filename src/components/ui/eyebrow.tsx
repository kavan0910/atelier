import type { ReactNode } from "react";
import { cn } from "./cn";

/**
 * <Eyebrow index={3}>Today's looks</Eyebrow>
 * A small HUD label: mono, 12px, uppercase (short words only). With `index`, the number is set as a two-digit
 * mono numeral in a square, like a pin. Prefer <HudLabel> from "@/components/studio" in new work.
 */
export function Eyebrow({ children, index, as: Tag = "p", className }: { children: ReactNode; index?: string | number; as?: "p" | "span" | "h2" | "h3" | "div"; className?: string }) {
  return (
    <Tag className={cn("eyebrow inline-flex items-center gap-2.5", className)}>
      {index != null && <span className="plaque text-ink">{String(index).padStart(2, "0")}</span>}
      <span>{children}</span>
    </Tag>
  );
}
