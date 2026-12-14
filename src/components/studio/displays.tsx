"use client";
/* eslint-disable @next/next/no-img-element -- user files come from an authenticated route */
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { ChevronIcon } from "@/components/room/icons";
import type { RailGarment } from "./hanger-rail";

/**
 * Boutique displays: each kind of product shown the way a fine shop shows it, not on a clothes rail.
 *
 *   perfume  a glass vitrine: bottles stand on lit glass shelves with a soft reflection; a bottle lifts into a spotlight
 *   shoes    a shoe rack: pairs sit on angled slats with a contact shadow; a pair slides forward
 *   watch    a dark watch case: each watch on its cushion under a glass sheen; it lifts off the cushion
 *   jewel    a velvet tray of round wells
 *   bag      a shelving unit of cubbies with a lit back wall; a bag rises
 *   pegs     a pegboard (caps, belts, scarves, sunglasses): pieces hang from hooks and sway
 *
 * Furniture is sized to what it holds (a case for two watches is small) and centred on the same axis as the clothes
 * rails, shelves run unbroken under each row (a part-filled last row is centred), and every
 * piece is a button (opens the item sheet) with a small museum label. Motion is transform and opacity only; reduced
 * motion keeps everything still. Pieces settle into place once, staggered, on first paint.
 */
export type DisplayKind = "perfume" | "shoes" | "watch" | "jewel" | "bag" | "pegs";

const FRAGRANCE = /\b(fragrances?|perfumes?|colognes?|parfum|attars?|ittar|edp|edt|eau de)\b/i;

/** Which display a piece belongs on; null = the clothes rail. */
export function displayFor(item: { categoryGroup: string; category: string; name: string }): DisplayKind | null {
  if (FRAGRANCE.test(`${item.category} ${item.name}`)) return "perfume";
  switch (item.categoryGroup) {
    case "footwear":
      return "shoes";
    case "watch":
      return "watch";
    case "jewellery":
      return "jewel";
    case "bag":
      return "bag";
    case "accessory":
      return "pegs"; // caps, belts, scarves, sunglasses…
    default:
      return null;
  }
}

type Props = { items: RailGarment[]; label: string; onSelect?: (id: string) => void; className?: string };

export function Display({ kind, ...p }: Props & { kind: DisplayKind }) {
  switch (kind) {
    case "perfume":
      return <PerfumeVitrine {...p} />;
    case "shoes":
      return <ShoeRack {...p} />;
    case "watch":
      return <Case {...p} variant="watch" />;
    case "jewel":
      return <Case {...p} variant="jewel" />;
    case "bag":
      return <Cubbies {...p} />;
    case "pegs":
      return <Pegboard {...p} />;
  }
}

/** Settles into place once on first paint (staggered); still with reduced motion. */
const settle = (i: number): CSSProperties => ({ animationDelay: `${Math.min(i, 12) * 55}ms` });
const SETTLE = "motion-safe:animate-[atelier-settle_560ms_cubic-bezier(.2,.8,.2,1)_both]";
const EASE = "transition-transform duration-300 ease-[cubic-bezier(.2,.8,.2,1)]";

/** The museum label under a piece. Fixed two-line height so rows line up. */
function Label({ it, className, dark }: { it: RailGarment; className?: string; dark?: boolean }) {
  return (
    <span className={cn("block h-[60px] px-1 pt-2.5 text-center", className)}>
      <span className={cn("line-clamp-2 text-[12px] leading-[1.35] transition-colors", dark ? "text-[#e9e3dc] group-hover:text-white" : "text-ink-2 group-hover:text-ink")}>{it.name}</span>
      {it.tag != null && (
        <span className={cn("mono mt-0.5 block text-[11px]", dark ? "text-[#b9b0a6]" : "text-ink-3")}>
          <span className="sr-only">, </span>
          {it.tag}
        </span>
      )}
    </span>
  );
}

/** A piece as a list item and button. `children` draws it on its display. */
function Piece({ it, i, onSelect, children, className, style, dark, row }: { it: RailGarment; i: number; onSelect?: (id: string) => void; children: ReactNode; className?: string; style?: CSSProperties; dark?: boolean; row?: boolean }) {
  // On shelves the list item sits inside a row wrapper, so it's a div with the listitem role.
  const Tag = row ? "div" : "li";
  return (
    <Tag role={row ? "listitem" : undefined} data-testid={it.testId} className={cn("min-w-0 shrink-0", SETTLE, className)} style={{ ...settle(i), ...style }}>
      {onSelect ? (
        <button
          type="button"
          onClick={() => onSelect(it.id)}
          className={cn("group relative block w-full rounded-[10px] text-left outline-offset-2 focus-visible:outline-2", dark ? "focus-visible:outline-[#e9e3dc]" : "focus-visible:outline-ink")}
        >
          {children}
        </button>
      ) : (
        <div role="group" aria-label={it.name} className="group relative block w-full">
          {children}
        </div>
      )}
    </Tag>
  );
}

function Img({ it, className, style }: { it: RailGarment; className?: string; style?: CSSProperties }) {
  return it.src ? (
    <img src={it.src} alt="" loading="lazy" decoding="async" draggable={false} className={cn("select-none object-contain", className)} style={style} />
  ) : (
    <span aria-hidden className={cn("block aspect-[3/4] rounded-[6px]", className)} style={{ background: it.swatch ?? "var(--surface-2)", ...style }} />
  );
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * A snapping scroller's current index (from its scroll position) and a way to step to the next or previous slot.
 * `axis` "x" for a sideways shelf, "y" for a rack you scroll down.
 */
function useSnap(axis: "x" | "y", count: number, slot: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [inView, setInView] = useState(1);
  const [edges, setEdges] = useState({ start: true, end: count <= 1 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const read = () => {
      raf = 0;
      const pos = axis === "x" ? el.scrollLeft : el.scrollTop;
      const size = axis === "x" ? el.clientWidth : el.clientHeight;
      const full = axis === "x" ? el.scrollWidth : el.scrollHeight;
      // The first slot in view, and how many fit in the window.
      const shown = Math.max(1, Math.min(count, Math.floor((size + 4) / slot)));
      setInView(shown);
      setIndex(Math.max(0, Math.min(count - shown, Math.round(pos / slot))));
      setEdges({ start: pos <= 2, end: pos + size >= full - 2 });
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(read);
    };
    read();
    el.addEventListener("scroll", onScroll, { passive: true });
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", onScroll);
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [axis, count, slot]);
  const step = (dir: 1 | -1) => {
    const el = ref.current;
    if (!el) return;
    const reduce = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (axis === "x") el.scrollBy({ left: dir * slot, behavior: reduce ? "auto" : "smooth" });
    else el.scrollBy({ top: dir * slot, behavior: reduce ? "auto" : "smooth" });
  };
  return { ref, index, inView, edges, step };
}

/** The counter and arrows under a scrolling display, like the clothes rail's "01 / 10". */
function Stepper({ index, inView, count, edges, step, axis, label }: { index: number; inView: number; count: number; edges: { start: boolean; end: boolean }; step: (d: 1 | -1) => void; axis: "x" | "y"; label: string }) {
  // Everything already in view: nothing to step through.
  if (count <= 1 || (edges.start && edges.end)) return null;
  const btn = "grid size-11 place-items-center rounded-full text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent";
  return (
    <div className="mt-2 flex items-center justify-center gap-2">
      <button type="button" className={btn} aria-label={`Previous in ${label}`} disabled={edges.start} onClick={() => step(-1)}>
        <ChevronIcon dir={axis === "x" ? "left" : "up"} size={18} />
      </button>
      <span className="mono min-w-16 text-center text-[11px] text-ink-3" aria-live="polite">
        {inView > 1 ? `${pad2(index + 1)}–${pad2(index + inView)}` : pad2(index + 1)} / {pad2(count)}
      </span>
      <button type="button" className={btn} aria-label={`Next in ${label}`} disabled={edges.end} onClick={() => step(1)}>
        <ChevronIcon dir={axis === "x" ? "right" : "down"} size={18} />
      </button>
    </div>
  );
}

// ───────────── perfume: one long glass shelf you scroll sideways ─────────────

const BOTTLE_H = 168;
const BOTTLE_COL = 156;

function PerfumeVitrine({ items, label, onSelect, className }: Props) {
  const { ref, index, inView, edges, step } = useSnap("x", items.length, BOTTLE_COL);
  const fade = `linear-gradient(to right, ${edges.start ? "black" : "transparent"}, black 48px, black calc(100% - 48px), ${edges.end ? "black" : "transparent"})`;
  return (
    <div className={cn("px-3", className)}>
      <div className="relative mx-auto max-w-full overflow-hidden rounded-[22px] pb-1 pt-8" style={{ width: items.length * BOTTLE_COL + 48, background: "linear-gradient(180deg, var(--surface) 0%, var(--canvas) 100%)", boxShadow: "inset 0 0 0 1px var(--line)" }}>
        {/* The vitrine's lit top: one soft pool of light from above */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-36" style={{ background: "radial-gradient(60% 100% at 50% 0%, var(--vitrine-glow), transparent 70%)" }} />
        <div
          ref={ref}
          role="list"
          aria-label={label}
          tabIndex={0}
          className="no-scrollbar relative snap-x snap-mandatory overflow-x-auto overscroll-x-contain scroll-px-6 outline-offset-[-2px]"
          style={{ maskImage: fade, WebkitMaskImage: fade }}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
              e.preventDefault();
              step(e.key === "ArrowRight" ? 1 : -1);
            }
          }}
        >
          {/* One glass shelf the length of the collection; it scrolls with the bottles. */}
          <div className="relative mx-auto flex w-max px-6">
            <span aria-hidden className="absolute inset-x-3 h-3 rounded-[2px]" style={{ top: BOTTLE_H, background: "var(--vitrine-glass)", boxShadow: "0 1px 0 var(--vitrine-edge) inset, 0 14px 16px -12px rgb(0 0 0 / 0.35)" }}>
              <span className="absolute inset-x-0 bottom-0 h-px" style={{ background: "var(--vitrine-lip)" }} />
            </span>
            {items.map((it, i) => (
              <Piece key={it.id} it={it} i={i} onSelect={onSelect} row className="snap-center" style={{ width: BOTTLE_COL }}>
                {/* Spotlight when you point at a bottle */}
                <span aria-hidden className="pointer-events-none absolute inset-x-3 -top-5 opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100" style={{ height: BOTTLE_H, background: "radial-gradient(50% 60% at 50% 35%, var(--vitrine-spot), transparent 75%)" }} />
                <span className="relative flex items-end justify-center px-4" style={{ height: BOTTLE_H }}>
                  <Img it={it} className={cn("relative z-[1] max-h-[92%] w-auto max-w-full drop-shadow-[0_8px_6px_rgb(0_0_0/0.14)]", EASE, "motion-safe:group-hover:-translate-y-2 motion-safe:group-focus-visible:-translate-y-2")} />
                </span>
                {/* Reflection in the glass */}
                <span aria-hidden className="relative mt-3 block h-7 overflow-hidden opacity-20 transition-opacity duration-300 group-hover:opacity-5">
                  <span className="flex items-start justify-center px-4" style={{ height: BOTTLE_H, transform: "scaleY(-1)", transformOrigin: "50% 0", maskImage: "linear-gradient(to bottom, transparent 78%, black)", WebkitMaskImage: "linear-gradient(to bottom, transparent 78%, black)" }}>
                    <span className="flex h-full items-end justify-center">
                      <Img it={it} className="max-h-[92%] w-auto max-w-full" />
                    </span>
                  </span>
                </span>
                <Label it={it} className="-mt-1" />
              </Piece>
            ))}
          </div>
        </div>
      </div>
      <Stepper index={index} inView={inView} count={items.length} edges={edges} step={step} axis="x" label={label} />
    </div>
  );
}

// ───────────── shoes: a tall rack you scroll down, one pair per slat ─────────────

const SHOE_H = 150;
const SHOE_SLOT = 236; // shoe + slat + label: one slat fills the window

function ShoeRack({ items, label, onSelect, className }: Props) {
  const { ref, index, inView, edges, step } = useSnap("y", items.length, SHOE_SLOT);
  const fade = `linear-gradient(to bottom, ${edges.start ? "black" : "transparent"}, black 28px, black calc(100% - 28px), ${edges.end ? "black" : "transparent"})`;
  return (
    <div className={cn("px-3", className)}>
      {/* Two uprights frame the rack; the window shows one slat at a time. */}
      <div className="relative mx-auto w-[min(100%,320px)] border-x-[4px] border-ink-2/70">
        <div
          ref={ref}
          role="list"
          aria-label={label}
          tabIndex={0}
          className="no-scrollbar snap-y snap-mandatory overflow-y-auto outline-offset-[-2px]"
          style={{ height: SHOE_SLOT, maskImage: fade, WebkitMaskImage: fade }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              step(e.key === "ArrowDown" ? 1 : -1);
            }
          }}
        >
          {items.map((it, i) => (
            <Piece key={it.id} it={it} i={i} onSelect={onSelect} row className="snap-start" style={{ height: SHOE_SLOT }}>
              <span className="relative flex items-end justify-center px-8 pt-4" style={{ height: SHOE_H }}>
                {/* Contact shadow on the slat */}
                <span aria-hidden className={cn("absolute bottom-0 left-1/2 h-3 w-2/3 -translate-x-1/2 rounded-[50%] bg-black/25 blur-[6px]", EASE, "motion-safe:group-hover:scale-x-110")} />
                <Img it={it} className={cn("relative max-h-full w-auto max-w-full", EASE, "motion-safe:group-hover:-translate-y-1 motion-safe:group-hover:scale-[1.05] motion-safe:group-focus-visible:scale-[1.05]")} />
              </span>
              {/* This pair's slat: an angled top face and a front lip, wall to wall */}
              <span aria-hidden className="block">
                <span className="block h-4" style={{ background: "linear-gradient(180deg, var(--surface-2), var(--line-strong))", transform: "perspective(320px) rotateX(52deg)", transformOrigin: "50% 100%" }} />
                <span className="block h-1.5 bg-ink-2/70" />
              </span>
              <Label it={it} />
            </Piece>
          ))}
        </div>
      </div>
      <Stepper index={index} inView={inView} count={items.length} edges={edges} step={step} axis="y" label={label} />
    </div>
  );
}

// ───────────── watches and jewellery: a case ─────────────

function Case({ items, label, onSelect, className, variant }: Props & { variant: "watch" | "jewel" }) {
  const watch = variant === "watch";
  return (
    <div className={cn("px-3", className)}>
      {/* The case is as wide as its contents. */}
      <div className="relative mx-auto w-fit max-w-full rounded-[24px] p-3 md:p-3.5" style={{ background: "linear-gradient(160deg, #2b2724, #171514)", boxShadow: "0 22px 40px -24px rgb(0 0 0 / 0.6), inset 0 1px 0 rgb(255 255 255 / 0.08)" }}>
        <div className="relative overflow-hidden rounded-[16px] px-4 pb-3 pt-5 md:px-5" style={{ background: watch ? "radial-gradient(120% 90% at 50% 0%, #3a3430, #1d1a18)" : "radial-gradient(120% 90% at 50% 0%, #2f3a4a, #161c25)" }}>
          <ul aria-label={label} className="relative m-0 flex list-none flex-wrap justify-center gap-x-4 gap-y-3 p-0">
            {items.map((it, i) => (
              <Piece key={it.id} it={it} i={i} onSelect={onSelect} dark style={{ width: watch ? 112 : 104 }}>
                <span
                  className={cn("relative mx-auto flex items-center justify-center", watch ? "h-[148px] w-[92px] rounded-[18px]" : "size-[92px] rounded-full")}
                  style={{
                    background: watch ? "linear-gradient(180deg, #3b3531, #24201d)" : "radial-gradient(70% 70% at 50% 40%, #364457, #1b2330)",
                    boxShadow: watch ? "inset 0 2px 3px rgb(255 255 255 / 0.08), inset 0 -10px 18px rgb(0 0 0 / 0.45), 0 1px 0 rgb(255 255 255 / 0.04)" : "inset 0 6px 14px rgb(0 0 0 / 0.6), inset 0 -2px 2px rgb(255 255 255 / 0.06)",
                  }}
                >
                  <Img it={it} className={cn("relative drop-shadow-[0_8px_8px_rgb(0_0_0/0.5)]", EASE, "motion-safe:group-hover:-translate-y-1.5 motion-safe:group-hover:scale-[1.05] motion-safe:group-focus-visible:-translate-y-1.5", watch ? "max-h-[124px] w-[80px]" : "max-h-[62px] w-[62px]")} />
                </span>
                <Label it={it} dark />
              </Piece>
            ))}
          </ul>
          {/* The glass lid's sheen */}
          <span aria-hidden className="pointer-events-none absolute inset-0" style={{ background: "linear-gradient(115deg, rgb(255 255 255 / 0.10) 0%, rgb(255 255 255 / 0.02) 35%, transparent 55%)" }} />
        </div>
      </div>
    </div>
  );
}

// ───────────── bags: a shelving unit of cubbies ─────────────

function Cubbies({ items, label, onSelect, className }: Props) {
  const SIZE = 168;
  return (
    <div className={cn("px-3", className)}>
      {/* One unit: the frame shows between the cubbies. Sized to its contents. */}
      <div className="mx-auto w-fit max-w-full rounded-[16px] bg-ink-2/80 p-1.5">
        <ul aria-label={label} className="m-0 flex list-none flex-wrap justify-center gap-1.5 p-0">
          {items.map((it, i) => (
            <Piece key={it.id} it={it} i={i} onSelect={onSelect} style={{ width: SIZE }} className="overflow-hidden rounded-[11px] bg-canvas">
              <span className="relative block overflow-hidden bg-surface-2" style={{ height: SIZE, boxShadow: "inset 0 16px 24px -14px rgb(0 0 0 / 0.32), inset 0 -2px 0 var(--line-strong)" }}>
                <span aria-hidden className="absolute inset-x-0 top-0 h-1/2" style={{ background: "radial-gradient(60% 80% at 50% 0%, var(--vitrine-glow), transparent 75%)" }} />
                <span className="absolute inset-x-5 bottom-0 top-7 flex items-end justify-center">
                  <span aria-hidden className="absolute bottom-0 h-2 w-2/3 rounded-[50%] bg-black/25 blur-[5px]" />
                  <Img it={it} className={cn("relative max-h-full w-auto max-w-full", EASE, "motion-safe:group-hover:-translate-y-2 motion-safe:group-focus-visible:-translate-y-2")} />
                </span>
              </span>
              <Label it={it} className="pb-1" />
            </Piece>
          ))}
        </ul>
      </div>
    </div>
  );
}

// ───────────── caps, belts and the rest: pegboard ─────────────

function Pegboard({ items, label, onSelect, className }: Props) {
  return (
    <div className={cn("px-3", className)}>
      <div className="mx-auto w-fit max-w-full rounded-[20px] px-4 pb-3 pt-5 md:px-6" style={{ backgroundColor: "var(--surface)", backgroundImage: "radial-gradient(circle, var(--line-strong) 1.6px, transparent 2px)", backgroundSize: "22px 22px", backgroundPosition: "11px 11px", boxShadow: "inset 0 0 0 1px var(--line)" }}>
        <ul aria-label={label} className="m-0 flex list-none flex-wrap justify-center gap-x-4 gap-y-5 p-0">
          {items.map((it, i) => (
            <Piece key={it.id} it={it} i={i} onSelect={onSelect} style={{ width: 144 }}>
              <span className="relative block" style={{ transformOrigin: "50% 0" }}>
                {/* The peg */}
                <span aria-hidden className="relative z-[2] mx-auto block size-3.5 rounded-full bg-ink-2" style={{ boxShadow: "0 2px 3px rgb(0 0 0 / 0.3), inset 0 1px 1px rgb(255 255 255 / 0.25)" }} />
                <span className="block motion-safe:group-hover:animate-[atelier-sway_1.6s_ease-in-out]" style={{ transformOrigin: "50% -6px" }}>
                  {/* The hook: from the peg down to the piece */}
                  <span aria-hidden className="mx-auto -mt-1 block h-4 w-[2px] rounded-full bg-ink-2" />
                  <span aria-hidden className="mx-auto -mt-[2px] block h-2 w-3 rounded-b-full border-x-2 border-b-2 border-ink-2" />
                  <span className="-mt-1 flex h-[124px] items-start justify-center px-3">
                    <Img it={it} className="max-h-full w-auto max-w-full drop-shadow-[0_10px_10px_rgb(0_0_0/0.15)]" />
                  </span>
                </span>
              </span>
              <Label it={it} />
            </Piece>
          ))}
        </ul>
      </div>
    </div>
  );
}
