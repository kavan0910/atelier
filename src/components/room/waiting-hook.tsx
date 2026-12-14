import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";

/**
 * @deprecated Kept with the same props; new work can build this from HudLabel + a thumbnail row.
 *
 * WaitingHook (alias BasketHook): things waiting for you (newly added pieces to review, items in the wash). A
 * plain section between hairlines: title, a mono count, a line of description, thumbnails, one action.
 *
 *   <WaitingHook title="Waiting for review" count={3} description="Check the details, then add them."
 *     action={<Button size="sm" href="/wardrobe/review">Review 3 pieces</Button>}>
 *     {pending.map((p) => <WaitingThumb key={p.id} src={p.image} alt={p.name} />)}
 *   </WaitingHook>
 */
export function WaitingHook({
  title,
  count,
  description,
  action,
  children,
  className,
}: {
  title: ReactNode;
  count?: number;
  description?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("relative border-y border-line py-4 md:py-5", className)}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-body font-medium text-ink">{title}</h3>
        {count != null && <span className="hud">{count} waiting</span>}
      </div>
      {description && <p className="mt-1 text-small text-ink-2">{description}</p>}
      {children && <div className="mt-4 flex gap-2 overflow-x-auto pb-1 no-scrollbar">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </section>
  );
}
export const BasketHook = WaitingHook;

/** A small thumbnail for a WaitingHook. `tilt` is ignored (kept for compatibility). */
export function WaitingThumb({ src, alt = "", swatch }: { src?: string; alt?: string; swatch?: string; tilt?: number }) {
  return (
    <span className="studio-stage block size-14 shrink-0 overflow-hidden rounded-[4px] shadow-[inset_0_0_0_1px_var(--line)] md:size-16">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} loading="lazy" className="size-full object-contain p-1" />
      ) : (
        <span className="block size-full" style={{ background: swatch ?? "var(--surface-2)" }} role={alt ? "img" : undefined} aria-label={alt || undefined} />
      )}
    </span>
  );
}
