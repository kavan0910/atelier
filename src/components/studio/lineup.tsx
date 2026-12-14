"use client";
import { Children, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn, relativeUnless } from "@/components/ui/cn";
import { useReducedMotion } from "@/components/shell/motion-prefs";
import { SPRINGS, project, rubberband, spring, velocityTracker, type Spring } from "@/components/room/spring";

const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Lineup: a runway lineup. Items stand side by side on the studio floor with the centre one in focus; the others
 * shrink, fade and blur by their distance from the centre.
 *
 *   <Lineup label="Today's looks" index={i} onIndexChange={setI} itemLabel={(i) => looks[i].name}>
 *     {looks.map((l) => <img key={l.id} src={l.render} alt={l.name} className="h-[60dvh] w-auto" />)}
 *   </Lineup>
 *
 * - Controlled (`index` + `onIndexChange`) or uncontrolled (`defaultIndex`).
 * - Drag or flick sideways: tracks 1:1, projects the flick's momentum to choose the look, rubber-bands at the
 *   ends, settles with a critically damped spring (a little bounce only after a flick). Interruptible.
 * - Keyboard: the lineup is a focusable region; ←/→, Home/End. Tapping a side item brings it to the centre (its
 *   own links and buttons work only once it is centred; side items are inert).
 * - Items are bottom-aligned (feet on the floor) and scale from the bottom.
 * - Reduced motion: no blur, no glide; the lineup re-arranges at once with a short crossfade.
 * `spacing` is the distance between neighbours as a fraction of the item width (default 0.8).
 */
export function Lineup({
  children,
  index: controlled,
  defaultIndex = 0,
  onIndexChange,
  label,
  itemLabel,
  spacing = 0.8,
  visible = 2,
  className,
}: {
  children: ReactNode;
  index?: number;
  defaultIndex?: number;
  onIndexChange?: (i: number) => void;
  /** Accessible name of the region, e.g. "Today's looks". */
  label: string;
  /** Accessible name per item ("Safe look"); default "Look n". */
  itemLabel?: (i: number) => string;
  spacing?: number;
  /** How many neighbours stay visible on each side (default 2). */
  visible?: number;
  className?: string;
}) {
  const items = Children.toArray(children);
  const n = items.length;
  const reduced = useReducedMotion();
  const [own, setOwn] = useState(defaultIndex);
  const index = clamp(controlled ?? own, 0, Math.max(0, n - 1));
  const root = useRef<HTMLDivElement>(null);
  const els = useRef<(HTMLDivElement | null)[]>([]);
  const step = useRef(200); // px between neighbours
  const sp = useRef<Spring | null>(null);
  const drag = useRef<{ x0: number; p0: number; moved: boolean; tracker: ReturnType<typeof velocityTracker>; id: number } | null>(null);
  const suppressClick = useRef(false);

  const select = useCallback(
    (i: number) => {
      const t = clamp(i, 0, n - 1);
      if (controlled === undefined) setOwn(t);
      onIndexChange?.(t);
    },
    [controlled, n, onIndexChange],
  );

  /** Lay every item out for a continuous position p (0 … n-1). */
  const paint = useCallback(
    (p: number) => {
      const w = step.current;
      els.current.forEach((el, i) => {
        if (!el) return;
        const d = i - p;
        const ad = Math.abs(d);
        const x = Math.sign(d) * w * (ad <= 1 ? ad : 1 + (ad - 1) * 0.72);
        const s = 1 - Math.min(ad, 3) * 0.13;
        const o = ad > visible + 0.5 ? 0 : clamp(1 - ad * 0.3, 0.12, 1);
        el.style.transform = `translate3d(${x.toFixed(2)}px,0,0) scale(${s.toFixed(4)})`;
        el.style.opacity = o.toFixed(3);
        el.style.filter = reduced || ad < 0.04 ? "" : `blur(${(Math.min(ad, 2) * 2.4).toFixed(2)}px)`;
        el.style.zIndex = String(100 - Math.round(ad * 10));
        el.style.visibility = ad > visible + 0.6 ? "hidden" : "";
      });
    },
    [reduced, visible],
  );

  // Measure the neighbour distance from the item width.
  useIso(() => {
    const el = els.current[0];
    if (!el) return;
    const measure = () => {
      step.current = el.offsetWidth * spacing;
      paint(sp.current?.value ?? index);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
     
  }, [spacing, paint, n]);

  // One spring drives the position; created once per paint function.
  useIso(() => {
    const s = spring(sp.current?.value ?? index, SPRINGS.lineup, paint);
    sp.current = s;
    paint(s.value);
    return () => s.stop();
     
  }, [paint]);

  // Follow the index (keyboard, clicks, the parent).
  useEffect(() => {
    const s = sp.current;
    if (!s || drag.current) return;
    if (reduced) {
      if (Math.abs(s.value - index) > 0.01) {
        s.set(index);
        root.current?.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 180, easing: "ease-out" });
      }
      return;
    }
    if (Math.abs(s.value - index) > 0.001) s.to(index, { config: SPRINGS.lineup });
  }, [index, reduced]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !sp.current) return;
    const s = sp.current;
    s.stop();
    const tracker = velocityTracker();
    tracker.add(e.clientX);
    drag.current = { x0: e.clientX, p0: s.value, moved: false, tracker, id: e.pointerId };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    d.tracker.add(e.clientX);
    const dx = e.clientX - d.x0;
    if (!d.moved) {
      if (Math.abs(dx) < 8) return;
      d.moved = true;
      try {
        root.current?.setPointerCapture(e.pointerId);
      } catch {
        /* pointer already released */
      }
    }
    let p = d.p0 - dx / step.current;
    if (p < 0) p = -rubberband(-p, 1, 0.4);
    else if (p > n - 1) p = n - 1 + rubberband(p - (n - 1), 1, 0.4);
    sp.current?.set(p);
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    const s = sp.current;
    if (!d || !s) return;
    if (!d.moved) {
      // A tap: let the click handler decide. Resume settling if a glide was interrupted.
      s.to(index);
      return;
    }
    suppressClick.current = true;
    const v = d.tracker.get(); // px/s, positive = finger moving right = position decreasing
    const landing = s.value - project(v, 0.995) / step.current;
    const target = clamp(Math.round(landing), 0, n - 1);
    const flick = Math.abs(v) > 600;
    if (reduced) {
      s.set(target);
    } else {
      s.to(target, { velocity: -v / step.current, config: flick ? SPRINGS.flick : SPRINGS.lineup });
    }
    if (target !== index) select(target);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const k = e.key;
    if (k === "ArrowRight" || k === "ArrowLeft" || k === "Home" || k === "End") {
      e.preventDefault();
      select(k === "Home" ? 0 : k === "End" ? n - 1 : index + (k === "ArrowRight" ? 1 : -1));
    }
  };

  const name = (i: number) => itemLabel?.(i) ?? `Look ${i + 1}`;

  return (
    <div
      ref={root}
      role="region"
      aria-roledescription="lineup"
      aria-label={label}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDragStart={(e) => e.preventDefault()}
      onClickCapture={(e) => {
        if (suppressClick.current) {
          suppressClick.current = false;
          e.preventDefault();
          e.stopPropagation();
        }
      }}
      className={cn(relativeUnless(className), "grid touch-pan-y select-none place-items-end justify-items-center overflow-hidden outline-offset-[-2px]", className)}
    >
      <p className="sr-only" aria-live="polite">
        {name(index)}, {index + 1} of {n}
      </p>
      {items.map((child, i) => {
        const centre = i === index;
        return (
          <div
            key={i}
            ref={(el) => {
              els.current[i] = el;
            }}
            role="group"
            aria-roledescription="look"
            aria-label={`${name(i)}, ${i + 1} of ${n}`}
            aria-current={centre ? "true" : undefined}
            onClick={centre ? undefined : () => select(i)}
            className={cn("col-start-1 row-start-1 origin-bottom", !centre && "cursor-pointer")}
            style={{ willChange: "transform, opacity, filter" } as CSSProperties}
          >
            <div inert={!centre}>{child}</div>
          </div>
        );
      })}
    </div>
  );
}
