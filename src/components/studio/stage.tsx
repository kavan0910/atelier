import type { ElementType, ReactNode } from "react";
import { cn, relativeUnless } from "@/components/ui/cn";
import { CropCorners } from "./hud";

type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
const POS: Record<Corner, string> = {
  // Clear of the crop marks (inset 12px, 16px long): 32px in on phones, 36px from md up.
  "top-left": "left-8 top-8 md:left-9 md:top-9",
  "top-right": "right-8 top-8 md:right-9 md:top-9 text-right",
  "bottom-left": "bottom-8 left-8 md:bottom-9 md:left-9",
  "bottom-right": "bottom-8 right-8 md:bottom-9 md:right-9 text-right",
};

/**
 * Stage: the photo studio. A white-to-cool-grey sweep (graphite at night) behind people and products, with
 * optional HUD crop corners and up to two overlay slots for HUD text. The stage is a backdrop, not a card: no
 * border, no shadow. One stage per screen moment (Today's runway, the item page hero, the rail).
 *
 *   <Stage corners meta={<MetaBlock lines={[["look", "01/06"]]} />} label={<HudLabel>Look 01</HudLabel>}>
 *     <Lineup …/>
 *   </Stage>
 *
 * - `corners` (default true): crop marks inset 12px.
 * - `meta`: slot for a MetaBlock (or any HUD), placed at `metaAt` (default "top-right"). Hidden below 360px
 *   wide only if you pass `metaHideOnPhone`.
 * - `label`: slot at `labelAt` (default "top-left"), e.g. a HudLabel and a look name.
 * - `floor` (default true): a faint horizon where the sweep meets the floor, at 82% height.
 * - `flush`: no radius (full-bleed on phones).
 * - `hudTheme`: force the HUD (corners, label, meta) to the "dark" or "light" ink, e.g. "dark" while a dark-backdrop
 *   portrait fills the stage. Default: follows the page theme.
 * Children fill the stage (`relative`); give the stage a height or let content size it.
 */
export function Stage({
  children,
  corners = true,
  meta,
  metaAt = "top-right",
  metaHideOnPhone,
  label,
  labelAt = "top-left",
  floor = true,
  flush,
  hudTheme,
  as: Tag = "div",
  className,
  "aria-label": ariaLabel,
}: {
  children?: ReactNode;
  corners?: boolean;
  meta?: ReactNode;
  metaAt?: Corner;
  metaHideOnPhone?: boolean;
  label?: ReactNode;
  labelAt?: Corner;
  floor?: boolean;
  flush?: boolean;
  hudTheme?: "light" | "dark";
  as?: ElementType;
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <Tag aria-label={ariaLabel} className={cn("studio-stage isolate overflow-hidden", relativeUnless(className), !flush && "rounded-stage", className)}>
      {floor && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-[82%] -z-10 h-px"
          style={{ background: "linear-gradient(90deg, transparent, var(--line), transparent)" }}
        />
      )}
      {corners && (
        <span data-theme={hudTheme} className="pointer-events-none absolute inset-0 z-[2] bg-transparent">
          <CropCorners />
        </span>
      )}
      {label && (
        <div data-theme={hudTheme} className={cn("absolute z-[2] max-w-[70%] text-ink", POS[labelAt])}>
          {label}
        </div>
      )}
      {meta && (
        <div data-theme={hudTheme} className={cn("absolute z-[2] text-ink", POS[metaAt], metaHideOnPhone && "hidden sm:block")}>
          {meta}
        </div>
      )}
      {children}
    </Tag>
  );
}
