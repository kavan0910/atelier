import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { CropCorners } from "@/components/studio/hud";

/**
 * @deprecated The arched mirror is now a studio frame. New work: <Stage> from "@/components/studio". The name and
 * props are kept so Today, try-on, Me and portrait screens keep working.
 *
 * MirrorArch: frames images of YOU (portrait, try-on renders, mirror check, body photos) in a studio frame: a
 * square-cut box on the studio sweep with HUD crop corners. Dark-safe for the rendered portraits (their own dark
 * backdrop simply fills the frame).
 *
 *   <MirrorArch ratio="3/4" className="w-72"><img src={render} alt="You in the navy blazer" className="size-full object-cover" /></MirrorArch>
 *   <MirrorArch caption="Front photo">…</MirrorArch>
 *
 * - `ratio`: CSS aspect-ratio, default "3/4". `ratio={null}` to size it with className (e.g. h-[70dvh]).
 * - `caption`: text under the frame (renders a <figure>/<figcaption>), set as a HUD label.
 */
export function MirrorArch({
  children,
  ratio = "3/4",
  caption,
  className,
  glassClassName,
}: {
  children?: ReactNode;
  ratio?: string | null;
  caption?: ReactNode;
  className?: string;
  glassClassName?: string;
}) {
  const Wrap = caption ? "figure" : "div";
  return (
    <Wrap className={cn("relative", className)}>
      <div className={cn("studio-stage relative h-full overflow-hidden rounded-panel", glassClassName)} style={ratio ? { aspectRatio: ratio } : undefined}>
        {children}
        <CropCorners inset={10} size={12} />
      </div>
      {caption && <figcaption className="hud mt-3 text-center">{caption}</figcaption>}
    </Wrap>
  );
}
