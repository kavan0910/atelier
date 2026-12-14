"use client";
import dynamic from "next/dynamic";
import { useLowPower, useReducedMotion } from "@/components/shell/motion-prefs";
import { cn } from "@/components/ui/cn";
import type { ClothingRailProps } from "./types";

const RailCanvas = dynamic(() => import("./rail-canvas"), {
  ssr: false,
  loading: () => <div className="absolute inset-0 animate-pulse bg-surface" aria-hidden />,
});

/**
 * Items as hanging cards on a 3D rack. Drag/flick (or horizontal trackpad scroll) with inertia, arrow keys
 * to browse, click/Enter → onSelect(id). Fills its container — size it with className (e.g. "h-[420px]").
 *
 * <ClothingRail items={[{ id, name, imageUrl, colors, laundry }]} onSelect={(id) => router.push(`/wardrobe/${id}`)} className="h-[420px]" />
 */
export function ClothingRail(props: ClothingRailProps) {
  const reduced = useReducedMotion();
  const lowPower = useLowPower();
  if (props.items.length === 0) {
    return (
      <div className={cn("grid min-h-48 place-items-center rounded-panel border border-dashed border-line-strong", props.className)}>
        <p className="text-small text-ink-3">No pieces to show on the rail.</p>
      </div>
    );
  }
  return (
    <div className={cn("relative min-h-64 overflow-hidden", props.className)}>
      <RailCanvas {...props} className="absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-ink" reduced={reduced} lowPower={lowPower} />
    </div>
  );
}
