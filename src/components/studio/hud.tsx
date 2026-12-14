import type { ElementType, ReactNode } from "react";
import { cn } from "@/components/ui/cn";

/**
 * CropCorners: the four HUD crop marks that frame a stage or a portrait. Decorative (aria-hidden), absolutely
 * positioned to fill the nearest positioned parent. `inset` in px, `size` is the arm length.
 *
 *   <div className="relative"><CropCorners /></div>
 */
export function CropCorners({ inset = 12, size = 14, className }: { inset?: number; size?: number; className?: string }) {
  const arm = { width: size, height: size };
  const c = "absolute border-ink-3";
  return (
    <span aria-hidden className={cn("pointer-events-none absolute inset-0 z-[1]", className)}>
      <span className={cn(c, "border-l border-t")} style={{ ...arm, left: inset, top: inset }} />
      <span className={cn(c, "border-r border-t")} style={{ ...arm, right: inset, top: inset }} />
      <span className={cn(c, "border-b border-l")} style={{ ...arm, left: inset, bottom: inset }} />
      <span className={cn(c, "border-b border-r")} style={{ ...arm, right: inset, bottom: inset }} />
    </span>
  );
}

/**
 * HudLabel: the small mono, uppercase label ("Look 01", "In this look", "Fabric"). Short words only.
 *   <HudLabel>Look 01</HudLabel>   <HudLabel as="h2" tone="ink">In this look</HudLabel>
 */
export function HudLabel({
  children,
  as: Tag = "span",
  tone = "muted",
  className,
  id,
}: {
  children: ReactNode;
  as?: ElementType;
  tone?: "muted" | "ink";
  className?: string;
  id?: string;
}) {
  return (
    <Tag id={id} className={cn("hud", tone === "ink" && "text-ink", className)}>
      {children}
    </Tag>
  );
}

/**
 * MetaBlock: a tiny monospace metadata block in a hairline box, the HUD readout in a stage corner.
 * Pass `lines` as [key, value] pairs (rendered `key: value`) or any children.
 *
 *   <MetaBlock lines={[["look", "01/06"], ["weather", "-4°C"], ["status", "clean"]]} />
 */
export function MetaBlock({ lines, children, className }: { lines?: [ReactNode, ReactNode][]; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("mono inline-block border border-line-strong px-2.5 py-2 text-[11px] leading-[1.5] text-ink-2", className)}>
      {lines?.map(([k, v], i) => (
        <div key={i} className="whitespace-nowrap">
          <span className="text-ink-3">{k}:</span> <span className="text-ink">{v}</span>
        </div>
      ))}
      {children}
    </div>
  );
}
