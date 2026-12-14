"use client";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { cn, relativeUnless } from "@/components/ui/cn";
import { useReducedMotion } from "@/components/shell/motion-prefs";
import { SPRINGS, project, spring, velocityTracker, type Spring } from "@/components/room/spring";

const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

export type OrbitItem = { id: string; node: ReactNode; /** Accessible name, e.g. "Navy blazer". */ label: string };

/**
 * Orbit: the products of a look on one tilted ring. The selected product sits in front at full size; the others
 * float behind it, smaller, fainter and softly blurred. Selecting another one turns the ring (shortest way round)
 * on a spring, so the products orbit past each other instead of cutting. Interruptible: a new selection
 * mid-turn re-targets from where the ring is.
 *
 *   <Orbit
 *     className="h-[420px]"
 *     items={look.items.map((it) => ({ id: it.id, label: it.name, node: <FloatingProduct src={it.cutout} alt="" /> }))}
 *     selectedId={sel}
 *     onSelect={setSel}
 *   />
 *
 * - Give the Orbit a height. `size` is the front product's width as a fraction of the box (default 0.5).
 * - Products behind are buttons ("Show Navy blazer"); the front one is plain content.
 * - Swipe (touch, pen or mouse drag) sideways to turn the ring: it follows the finger 1:1, and on release settles on
 *   the nearest product (a flick carries on, by projected momentum) and calls onSelect with it. Vertical swipes still
 *   scroll the page (touch-action: pan-y). ←/→ turn it from the keyboard. A drag never also counts as a tap.
 * - Reduced motion: no blur and no turning; the ring re-arranges at once with a short crossfade.
 */
export function Orbit({
  items,
  selectedId,
  onSelect,
  size = 0.5,
  className,
}: {
  items: OrbitItem[];
  selectedId: string;
  onSelect?: (id: string) => void;
  size?: number;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const n = items.length;
  const sel = Math.max(0, items.findIndex((it) => it.id === selectedId));
  const box = useRef<HTMLDivElement>(null);
  const els = useRef<(HTMLElement | null)[]>([]);
  const sp = useRef<Spring | null>(null);
  const drag = useRef<{ id: number; x0: number; y0: number; phi0: number; on: boolean; tracker: ReturnType<typeof velocityTracker> } | null>(null);
  const justDragged = useRef(false);
  const canTurn = !!onSelect && n > 1;
  /** Pixels of swipe that turn the ring by one product. */
  const step = () => Math.max(60, (box.current?.clientWidth ?? 300) * 0.32);
  /** The ring position (an integer) the current selection rests at; keyboard steps count from here, not mid-turn. */
  const restAt = useRef<number | null>(null);
  const settle = (phi: number, velocityPx = 0) => {
    const s = sp.current;
    if (!s || !onSelect) return;
    // A flick carries on by its projected momentum, but never more than three products.
    const flick = Math.max(-3, Math.min(3, Math.round(-project(velocityPx, 0.996) / step())));
    const target = Math.round(phi) + flick;
    restAt.current = target;
    const id = items[((target % n) + n) % n]?.id;
    if (reduced) s.set(target);
    else s.to(target, { velocity: -velocityPx / step(), config: SPRINGS.flick });
    if (id && id !== selectedId) onSelect(id);
  };

  const paint = (phi: number) => {
    const b = box.current;
    if (!b) return;
    const W = b.clientWidth;
    const H = b.clientHeight;
    const rx = W * 0.4;
    const ry = H * 0.17;
    els.current.forEach((el, i) => {
      if (!el) return;
      const a = (2 * Math.PI * (i - phi)) / Math.max(1, n);
      const k = (Math.cos(a) + 1) / 2; // 1 front … 0 back
      const x = rx * Math.sin(a);
      const y = -ry * (1 - Math.cos(a));
      const s = 0.34 + 0.66 * k * k;
      el.style.transform = `translate3d(calc(-50% + ${x.toFixed(1)}px), calc(-50% + ${y.toFixed(1)}px), 0) scale(${s.toFixed(4)})`;
      el.style.opacity = (0.4 + 0.6 * k).toFixed(3);
      el.style.filter = reduced || k > 0.98 ? "" : `blur(${((1 - k) * 2.5).toFixed(2)}px)`;
      el.style.zIndex = String(Math.round(k * 100));
    });
  };
  const paintRef = useRef(paint);
  useIso(() => {
    paintRef.current = paint;
  });

  useIso(() => {
    const s = spring(sel, SPRINGS.lineup, (v) => paintRef.current(v));
    sp.current = s;
    paintRef.current(sel);
    const ro = new ResizeObserver(() => paintRef.current(s.value));
    if (box.current) ro.observe(box.current);
    return () => {
      s.stop();
      ro.disconnect();
    };
     
  }, [n]);

  useEffect(() => {
    const s = sp.current;
    if (!s || n === 0) return;
    // Shortest way round the ring.
    const target = sel + n * Math.round((s.value - sel) / n);
    restAt.current = target;
    if (reduced) {
      s.set(target);
      box.current?.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 180, easing: "ease-out" });
      return;
    }
    s.to(target);
  }, [sel, n, reduced]);

  return (
    <div
      ref={box}
      className={cn(relativeUnless(className), "isolate", canTurn && "touch-pan-y select-none", className)}
      {...(canTurn
        ? {
            role: "group",
            "aria-roledescription": "carousel",
            "aria-label": "Swipe or use the arrow keys to turn to another piece",
            tabIndex: 0,
            onKeyDown: (e: React.KeyboardEvent) => {
              if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
              e.preventDefault();
              settle((restAt.current ?? Math.round(sp.current?.value ?? sel)) + (e.key === "ArrowRight" ? 1 : -1));
            },
            onPointerDown: (e: React.PointerEvent) => {
              if (e.button !== 0 || !sp.current) return;
              const tracker = velocityTracker();
              tracker.add(e.clientX);
              drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, phi0: sp.current.value, on: false, tracker };
            },
            onPointerMove: (e: React.PointerEvent) => {
              const d = drag.current;
              if (!d || d.id !== e.pointerId || !sp.current) return;
              const dx = e.clientX - d.x0, dy = e.clientY - d.y0;
              if (!d.on) {
                // Only a clearly sideways move becomes a swipe; anything else stays a tap or a page scroll.
                if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
                d.on = true;
                sp.current.stop();
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              }
              d.tracker.add(e.clientX);
              sp.current.set(d.phi0 - dx / step());
            },
            onPointerUp: (e: React.PointerEvent) => {
              const d = drag.current;
              drag.current = null;
              if (!d || d.id !== e.pointerId || !d.on || !sp.current) return;
              justDragged.current = true;
              setTimeout(() => (justDragged.current = false), 0);
              settle(sp.current.value, d.tracker.get());
            },
            onPointerCancel: () => {
              const d = drag.current;
              drag.current = null;
              if (d?.on && sp.current) settle(sp.current.value);
            },
            // A swipe that ends over a product button must not also select it.
            onClickCapture: (e: React.MouseEvent) => {
              if (justDragged.current) {
                e.preventDefault();
                e.stopPropagation();
              }
            },
          }
        : {})}
    >
      {items.map((it, i) => {
        const front = i === sel;
        const style = { width: `${size * 100}%`, left: "50%", top: "58%" };
        const ref = (el: HTMLElement | null) => {
          els.current[i] = el;
        };
        return front || !onSelect ? (
          <div key={it.id} ref={ref} className="absolute origin-center" style={style} aria-hidden={!front || undefined}>
            {it.node}
          </div>
        ) : (
          <button
            key={it.id}
            ref={ref}
            type="button"
            onClick={() => onSelect(it.id)}
            aria-label={`Show ${it.label}`}
            className="absolute origin-center cursor-pointer outline-offset-4"
            style={style}
          >
            {it.node}
          </button>
        );
      })}
    </div>
  );
}
