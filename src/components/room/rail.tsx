"use client";
import { Children, useCallback, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { useReducedMotion } from "@/components/shell/motion-prefs";
import { ChevronIcon } from "./icons";

/**
 * @deprecated For the photographic garment rail use <HangerRail> from "@/components/studio". Rail stays for
 * category rows of arbitrary children (same props).
 *
 * Rail: a sideways row. Garments hang side by side on a rod and scroll sideways INSIDE the rail (snap per
 * hanger); the page itself never scrolls horizontally. Group the wardrobe into one Rail per category.
 *
 *   <Rail label="Tops" count={12} action={<Link href="/wardrobe?c=top">See all</Link>}>
 *     {tops.map((t) => <HangerCard key={t.id} name={t.name} src={t.image} href={`/wardrobe/${t.id}`} />)}
 *   </Rail>
 *
 * - Each child becomes one snap stop. `itemWidth` sets the hanger width (default 9.5rem; 11rem from md).
 * - Keyboard: the rail is a focusable region; arrow keys scroll it. With a mouse, previous/next buttons appear.
 * - Edges fade where garments run under the rail's ends, so you can tell there is more.
 */
export function Rail({
  label,
  count,
  action,
  children,
  itemWidth,
  className,
}: {
  label: ReactNode;
  count?: number;
  action?: ReactNode;
  children: ReactNode;
  itemWidth?: string;
  className?: string;
}) {
  const id = useId();
  const scroller = useRef<HTMLUListElement>(null);
  const reduced = useReducedMotion();
  const [edges, setEdges] = useState({ start: true, end: false });

  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const start = el.scrollLeft <= 2;
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
    setEdges((p) => (p.start === start && p.end === end ? p : { start, end }));
  }, []);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [measure]);

  const page = (dir: 1 | -1) => {
    const el = scroller.current;
    if (!el) return;
    el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: reduced ? "auto" : "smooth" });
  };

  const items = Children.toArray(children);
  const fade = `linear-gradient(90deg, ${edges.start ? "#000" : "transparent"} 0, #000 28px, #000 calc(100% - 28px), ${edges.end ? "#000" : "transparent"} 100%)`;

  return (
    <section aria-labelledby={id} className={cn("relative", className)}>
      <header className="mb-3 flex items-center gap-3 px-4 md:px-0">
        <h2 id={id} className="m-0 text-body font-medium text-ink">
          {label}
        </h2>
        {count != null && <span className="mono text-[12px] text-ink-3">{String(count).padStart(2, "0")}</span>}
        <span className="flex-1" />
        {action}
        <span className="hidden gap-1 [@media(pointer:fine)]:flex">
          <RailButton label="Scroll back" disabled={edges.start} onClick={() => page(-1)} dir="left" />
          <RailButton label="Scroll on" disabled={edges.end} onClick={() => page(1)} dir="right" />
        </span>
      </header>
      <div className="relative">
        <ul
          ref={scroller}
          role="list"
          tabIndex={0}
          aria-label={typeof label === "string" ? `${label}, scrolls sideways` : undefined}
          onKeyDown={(e) => {
            if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
            e.preventDefault();
            page(e.key === "ArrowRight" ? 1 : -1);
          }}
          className="no-scrollbar relative z-[1] flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain scroll-px-4 px-4 pb-4 outline-offset-[-2px] md:gap-4 md:scroll-px-0 md:px-0"
          style={{ WebkitMaskImage: fade, maskImage: fade, "--rail-item": itemWidth } as CSSProperties}
        >
          {items.map((child, i) => (
            <li key={i} className="w-[var(--rail-item,9.5rem)] shrink-0 snap-start md:w-[var(--rail-item,11rem)]">
              {child}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function RailButton({ label, disabled, onClick, dir }: { label: string; disabled: boolean; onClick: () => void; dir: "left" | "right" }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-11 place-items-center rounded-control border border-control text-ink-2 transition-[background-color,color,transform] duration-[var(--dur-quick)] hover:bg-surface-2 hover:text-ink active:scale-95 disabled:opacity-35"
    >
      <ChevronIcon dir={dir} size={18} />
    </button>
  );
}
