"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/components/ui/cn";
import { useReducedMotion } from "@/components/shell/motion-prefs";
import { HangerGlyph, HangerRail, type RailGarment } from "./hanger-rail";

const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;
const pad = (n: number) => String(n).padStart(2, "0");

/** Edge-on angle of a piece one slot or more away from the front, in degrees. */
const MAX_TURN = 68;
/** Pendulum: gravity in px/s² (with each hanger's length it sets the swing period), damping per second, angle cap. */
const GRAVITY = 9800;
const DAMPING = 1.8;
const MAX_SWING = 13;
const RAD = Math.PI / 180;

/**
 * TurnRail: a shop rail you flick through. Pieces hang packed and edge-on; the one at the front faces you. Everything
 * is tied to the rail's scroll position every frame, so while you slide, each piece turns as it passes the front
 * (edge-on → facing you → edge-on) and its neighbours ease aside to make room. Transforms and opacity only (GPU
 * composited): nothing reflows and React doesn't re-render while you slide, so it tracks the smallest movement.
 * Every hanger is a damped pendulum driven by the rail's acceleration: speed up and they lag, stop and they swing back
 * and forth and settle, each at its own length so the rail ripples instead of moving as one. Native momentum and
 * scroll-snap land a piece at the front. On desktop, pointing at a piece eases the front over to it.
 * A tap or click opens the piece; ←/→ step along the rail. Reduced motion: the plain, all-front HangerRail.
 */
export function TurnRail(props: { items: RailGarment[]; label: string; height?: number; onSelect?: (id: string) => void; className?: string }) {
  const reduced = useReducedMotion();
  if (reduced) return <HangerRail {...props} />;
  return <TurnRailInner {...props} />;
}

type Hanger = { theta: number; omega: number; len: number };

function TurnRailInner({ items, label, height = 220, onSelect, className }: { items: RailGarment[]; label: string; height?: number; onSelect?: (id: string) => void; className?: string }) {
  const ul = useRef<HTMLUListElement>(null);
  const pieces = useRef<(HTMLElement | null)[]>([]);
  const turns = useRef<(HTMLElement | null)[]>([]);
  const hover = useRef<number | null>(null);
  /** After the mouse leaves, the front glides (eased) back to the middle instead of snapping. */
  const glide = useRef(false);
  /** The piece a programmatic scroll (mouse leave, arrow keys) is heading to; the front glides straight there. */
  const heading = useRef<number | null>(null);
  const kick = useRef<() => void>(() => {});
  const activeRef = useRef(0);
  const [active, setActive] = useState(0);
  const n = items.length;

  useIso(() => {
    const el = ul.current;
    if (!el) return;
    // Each hanger's pendulum length varies a little, so they never swing in lockstep.
    const hangers: Hanger[] = Array.from({ length: n }, (_, i) => ({ theta: 0, omega: 0, len: 260 * (0.82 + ((i * 37) % 11) / 25) }));
    let slot = 62, wide = 196, padL = 0, viewW = el.clientWidth;
    const measure = () => {
      slot = (el.children[0] as HTMLElement | undefined)?.offsetWidth || slot;
      wide = pieces.current[0]?.offsetWidth || wide;
      padL = parseFloat(getComputedStyle(el).paddingLeft) || 0;
      viewW = el.clientWidth;
    };
    measure();

    let raf = 0, last = 0, still = 0;
    let prevX = el.scrollLeft, vel = 0, acc = 0;
    let anchor = el.scrollLeft + viewW / 2;

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, last ? (now - last) / 1000 : 1 / 60));
      last = now;
      // Rail motion: velocity and smoothed acceleration of the scroll position.
      const x = el.scrollLeft;
      const v = (x - prevX) / dt;
      prevX = x;
      acc += (Math.max(-40000, Math.min(40000, (v - vel) / dt)) - acc) * 0.4;
      vel = v;

      // The front: the middle of the rail (tracked exactly while sliding), or the piece a mouse points at (eased).
      const mid = x + viewW / 2;
      const pick = hover.current ?? (glide.current ? heading.current : null);
      const goal = pick != null ? padL + pick * slot + slot / 2 : mid;
      // Once the scroll has arrived, hand the front back to the middle of the rail.
      if (glide.current && heading.current != null && Math.abs(mid - goal) < 1 && Math.abs(anchor - goal) < 0.5) glide.current = false;
      if (hover.current != null || glide.current) anchor += (goal - anchor) * (1 - Math.exp(-dt * 14));
      else anchor = mid;
      let energy = Math.abs(goal - anchor);
      energy += Math.abs(v) * 0.02;

      let nearest = 0, nearestD = Infinity;
      for (let i = 0; i < n; i++) {
        const piece = pieces.current[i], turn = turns.current[i], h = hangers[i];
        if (!piece || !turn || !h) continue;
        // Pendulum in the rail's moving frame: θ'' = −(g/L)·θ − c·θ' − a/L. Sub-stepped for stability.
        for (let s = 0, sdt = dt / 4; s < 4; s++) {
          h.omega += (-(GRAVITY / h.len) * h.theta - DAMPING * h.omega - acc / h.len) * sdt;
          h.theta += h.omega * sdt;
        }
        if (Math.abs(h.theta) > MAX_SWING * RAD) {
          h.theta = Math.sign(h.theta) * MAX_SWING * RAD;
          h.omega *= 0.5;
        }
        energy += Math.abs(h.theta) * 60 + Math.abs(h.omega) * 12;

        const d = (padL + i * slot + slot / 2 - anchor) / slot; // slots from the front
        const ad = Math.abs(d);
        if (ad < nearestD) [nearest, nearestD] = [i, ad];
        // Off-screen pieces: skip the style writes.
        if (ad > viewW / slot) continue;
        const t = Math.min(1, ad);
        const ease = t * t * (3 - 2 * t); // smoothstep: settles gently into the front
        const shift = Math.sign(d) * ((wide - slot) / 2) * ease;
        const turnDeg = -Math.sign(d) * MAX_TURN * Math.min(1, ad * 1.1);
        piece.style.transform = `translate3d(calc(-50% + ${shift.toFixed(2)}px),0,0) rotate(${(h.theta / RAD).toFixed(3)}deg)`;
        piece.style.zIndex = String(100 - Math.round(ad * 10));
        turn.style.transform = `perspective(900px) rotateY(${turnDeg.toFixed(2)}deg) scale(${(1 - 0.07 * ease).toFixed(4)})`;
        turn.style.opacity = (1 - 0.14 * ease).toFixed(3);
      }
      if (nearest !== activeRef.current) {
        activeRef.current = nearest;
        setActive(nearest);
      }
      // Sleep once everything is at rest; scroll, hover and resize wake it.
      still = energy < 0.3 ? still + 1 : 0;
      raf = still > 12 ? 0 : requestAnimationFrame(frame);
    };
    const onTouch = () => {
      glide.current = false;
      heading.current = null;
      wake();
    };
    const wake = () => {
      still = 0;
      if (!raf) {
        last = 0;
        prevX = el.scrollLeft;
        raf = requestAnimationFrame(frame);
      }
    };
    kick.current = wake;
    const ro = new ResizeObserver(() => {
      measure();
      wake();
    });
    ro.observe(el);
    el.addEventListener("scroll", wake, { passive: true });
    el.addEventListener("touchstart", onTouch, { passive: true });
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      raf = 0;
      ro.disconnect();
      el.removeEventListener("scroll", wake);
      el.removeEventListener("touchstart", onTouch);
    };
  }, [n]);

  const goTo = (i: number) => {
    const el = ul.current;
    const k = Math.max(0, Math.min(n - 1, i));
    const li = el?.children[k] as HTMLElement | undefined;
    if (!el || !li) return;
    heading.current = k;
    el.scrollTo({ left: li.offsetLeft + li.offsetWidth / 2 - el.clientWidth / 2, behavior: "smooth" });
  };

  const g = items[Math.min(active, n - 1)];
  return (
    <div className={cn("relative isolate min-w-0", className)}>
      {/* The rod */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-[6px] z-[200] h-[2px] bg-ink-2" />
      <ul
        ref={ul}
        aria-label={label}
        tabIndex={0}
        onPointerLeave={() => {
          // Bring the piece you were pointing at to the middle; the front glides along with it.
          const h = hover.current;
          hover.current = null;
          if (h != null) {
            glide.current = true;
            goTo(h);
          }
          kick.current();
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
          e.preventDefault();
          hover.current = null;
          glide.current = true;
          goTo((glide.current && heading.current != null ? heading.current : activeRef.current) + (e.key === "ArrowRight" ? 1 : -1));
        }}
        className="no-scrollbar relative flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain px-[calc(50%-var(--slot)/2)] pb-4 outline-offset-[-2px] [--slot:62px] [--wide:196px] md:[--slot:74px] md:[--wide:224px]"
      >
        {items.map((it, i) => {
          const isActive = i === active;
          const name = typeof it.tag === "string" ? `${it.name}, ${it.tag}` : it.name;
          const inner = (
            <span ref={(el) => void (turns.current[i] = el)} className="block [backface-visibility:hidden] will-change-transform" style={{ transformOrigin: "50% 0" }}>
              <HangerGlyph className="relative z-[3] mx-auto" />
              <span className="relative -mt-[4px] block" style={{ height }}>
                {it.src ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={it.src} alt="" loading={i < 8 ? "eager" : "lazy"} decoding="async" draggable={false} className="size-full object-contain object-top" />
                ) : (
                  <span aria-hidden className="mx-auto block h-full w-3/4 rounded-b-[6px]" style={{ background: it.swatch ?? "var(--surface-2)" }} />
                )}
              </span>
            </span>
          );
          const pieceCls = "absolute top-0 left-1/2 block w-[var(--wide)] will-change-transform";
          const pieceStyle = { transformOrigin: "50% 6px", transform: "translate3d(-50%,0,0)" } as const;
          return (
            <li
              key={it.id}
              data-testid={it.testId}
              data-active={isActive || undefined}
              className="relative w-[var(--slot)] shrink-0 snap-center"
              style={{ height: height + 30 }}
              onPointerEnter={(e) => {
                if (e.pointerType !== "mouse") return;
                hover.current = i;
                kick.current();
              }}
            >
              {onSelect ? (
                <button
                  ref={(el) => void (pieces.current[i] = el)}
                  type="button"
                  aria-label={name}
                  aria-current={isActive || undefined}
                  onClick={() => onSelect(it.id)}
                  className={cn(pieceCls, "cursor-pointer rounded-panel text-left outline-offset-[-2px]")}
                  style={pieceStyle}
                >
                  {inner}
                </button>
              ) : (
                <div ref={(el) => void (pieces.current[i] = el)} aria-label={it.name} role="group" className={pieceCls} style={pieceStyle}>
                  {inner}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {g && (
        <div className="mt-1 flex flex-col items-center gap-0.5 px-4 text-center" aria-live="polite">
          <span className="mono text-[11px] text-ink-3">
            {pad(active + 1)} / {pad(n)}
          </span>
          <span className="max-w-full truncate text-[14px] font-medium text-ink">{g.name}</span>
          {g.tag != null && <span className="mono text-[11px] text-ink-3">{g.tag}</span>}
        </div>
      )}
    </div>
  );
}
