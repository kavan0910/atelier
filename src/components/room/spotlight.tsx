import type { CSSProperties, ElementType, ReactNode } from "react";
import { cn } from "@/components/ui/cn";

/** Kept for the Today weather mapping (light.ts). The studio no longer tints by weather. */
export type SpotlightLight = "warm" | "day" | "rain" | "snow" | "evening";

/**
 * @deprecated The studio has no spotlight glow. New work: <Stage> from "@/components/studio". Kept so the props
 * still work: it now renders only a soft contact shadow on the floor under its child (`floor`), shifted by `x`.
 * `light` and `strength` scale nothing but the shadow; weather is shown as text by the screens.
 */
export function Spotlight({
  light = "warm",
  x = 50,
  strength = 1,
  floor = true,
  as: Tag = "div",
  className,
  children,
}: {
  light?: SpotlightLight;
  x?: number;
  strength?: number;
  floor?: boolean;
  as?: ElementType;
  className?: string;
  children?: ReactNode;
}) {
  const pos = `${100 - Math.max(0, Math.min(100, x))}% 0%`;
  const pool: CSSProperties = {
    backgroundImage: floor ? `radial-gradient(18% 5% at 50% 95%, color-mix(in srgb, var(--contact) ${Math.round(60 * strength)}%, transparent) 0%, transparent 100%)` : undefined,
    backgroundSize: "200% 100%",
    backgroundRepeat: "no-repeat",
    backgroundPosition: pos,
  };
  return (
    <Tag className={cn("relative isolate", className)} data-spotlight={light}>
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 transition-[background-position] duration-[var(--dur-move)] ease-[var(--ease)] motion-reduce:transition-none" style={pool} />
      {children}
    </Tag>
  );
}
