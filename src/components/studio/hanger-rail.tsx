"use client";
import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { useReducedMotion } from "@/components/shell/motion-prefs";
import { SPRINGS, spring } from "@/components/room/spring";

export type RailGarment = {
  id: string;
  /** Garment name: the accessible name and the tag's second line. */
  name: string;
  /** A cutout (transparent background) reads best; any garment photo works. */
  src?: string;
  /** Short mono text on the tag ("$120", "14×", "New"). */
  tag?: ReactNode;
  href?: string;
  /** Fallback colour when there is no image. */
  swatch?: string;
  /** data-testid on the <li> (wardrobe E2E). Added for the wardrobe screen. */
  testId?: string;
};

/** The hanger glyph: a thin hook and shoulders, drawn in the ink ramp. */
export function HangerGlyph({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 80 30" className={cn("block h-[30px] w-[80px] text-ink-2", className)} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M40 15V10.5c0-1 .7-1.5 1.5-2a3.2 3.2 0 1 0-4.6-2.9" />
      <path d="M40 15 6 28.5h68L40 15Z" />
    </svg>
  );
}

/**
 * HangerRail: one long photographic rail. A thin rod runs across; each garment hangs from a hanger glyph with a
 * small tag. Scrolls sideways inside itself (native scroll, snap per hanger). The garments sway with the scroll
 * velocity, leaning against the motion and settling back on an under-damped spring when the rail stops.
 *
 *   <HangerRail label="Tops" items={tops.map((t) => ({ id: t.id, name: t.name, src: t.cutout, tag: `${t.wears}×`, href: `/wardrobe/${t.id}` }))} />
 *
 * - A list (`<ul>`) of links (or plain items). The rail is a focusable region; ←/→ scroll one hanger.
 * - `itemWidth` in px (default 132; 160 from md). `height` of the garment area in px (default 200).
 * - Reduced motion: no sway.
 */
export function HangerRail({
  items,
  label,
  itemWidth,
  height = 200,
  onSelect,
  className,
}: {
  items: RailGarment[];
  /** Items without `href` become buttons that call this (e.g. open the item sheet). Added for the wardrobe screen. */
  onSelect?: (id: string) => void;
  label: string;
  itemWidth?: number;
  height?: number;
  className?: string;
}) {
  const ul = useRef<HTMLUListElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const el = ul.current;
    if (!el || reduced) return;
    // One spring for the whole rail: the lean angle in degrees, written to a CSS variable.
    const s = spring(0, SPRINGS.sway, (deg) => el.style.setProperty("--sway", `${deg.toFixed(3)}deg`));
    let lastX = el.scrollLeft;
    let lastT = performance.now();
    let idle: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      const t = performance.now();
      const dt = Math.max(8, t - lastT);
      const v = ((el.scrollLeft - lastX) / dt) * 1000; // px/s
      lastX = el.scrollLeft;
      lastT = t;
      // Lean against the motion, up to 7°. Tracks critically while moving, swings back when it stops.
      s.to(Math.max(-7, Math.min(7, -v / 260)), { config: SPRINGS.lineup });
      clearTimeout(idle);
      idle = setTimeout(() => s.to(0, { config: SPRINGS.sway }), 90);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      clearTimeout(idle);
      s.stop();
      el.style.removeProperty("--sway");
    };
  }, [reduced]);

  const w = itemWidth ?? undefined;
  return (
    <div className={cn("relative min-w-0", className)}>
      {/* The rod */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-[6px] z-[2] h-[2px] bg-ink-2" />
      <ul
        ref={ul}
        aria-label={label}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
          e.preventDefault();
          const step = (ul.current?.querySelector("li")?.getBoundingClientRect().width ?? 140) + 8;
          ul.current?.scrollBy({ left: e.key === "ArrowRight" ? step : -step, behavior: reduced ? "auto" : "smooth" });
        }}
        className="no-scrollbar relative flex snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain scroll-px-4 px-4 pb-6 outline-offset-[-2px] [--sway:0deg] md:scroll-px-0 md:px-0"
      >
        {items.map((g, i) => {
          const body = (
            <>
              <HangerGlyph className="relative z-[3] mx-auto" />
              <span className="relative -mt-[4px] block" style={{ height }}>
                {g.src ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={g.src} alt="" loading="lazy" decoding="async" draggable={false} className="size-full object-contain object-top" />
                ) : (
                  <span aria-hidden className="mx-auto block h-full w-3/4 rounded-b-[6px]" style={{ background: g.swatch ?? "var(--surface-2)" }} />
                )}
                {g.tag != null && (
                  <span aria-hidden className="mono absolute left-[calc(50%+14px)] top-1 rounded-pin bg-surface px-1.5 py-0.5 text-[10px] leading-tight text-ink shadow-[var(--shadow-1),inset_0_0_0_1px_var(--line)]">
                    {g.tag}
                  </span>
                )}
              </span>
              <span className="mt-2 block truncate px-1 text-center text-[13px] text-ink-2">{g.name}</span>
            </>
          );
          // Each hanger swings from its hook with a slightly different weight so the rail never moves as a block.
          const k = 0.75 + ((i * 37) % 10) / 20;
          return (
            <li
              key={g.id}
              data-testid={g.testId}
              className="w-[132px] shrink-0 snap-start md:w-[160px]"
              style={{ width: w, rotate: `calc(var(--sway) * ${k.toFixed(2)})`, transformOrigin: "50% 6px" }}
            >
              {g.href ? (
                <Link href={g.href} aria-label={typeof g.tag === "string" ? `${g.name}, ${g.tag}` : g.name} className="block rounded-panel outline-offset-[-2px]">
                  {body}
                </Link>
              ) : onSelect ? (
                <button type="button" onClick={() => onSelect(g.id)} aria-label={typeof g.tag === "string" ? `${g.name}, ${g.tag}` : g.name} className="block w-full cursor-pointer rounded-panel text-left outline-offset-[-2px]">
                  {body}
                </button>
              ) : (
                <div aria-label={g.name} role="group">
                  {body}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
