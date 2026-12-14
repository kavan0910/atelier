"use client";
import { useEffect, useRef } from "react";
import { spring, type Spring } from "@/components/room/spring";
import { useReducedMotion } from "@/components/shell/motion-prefs";
import { cn } from "@/components/ui/cn";

/**
 * The studio cut inside a frame (name kept for its callers): while something is being prepared the frame shows the
 * empty studio sweep with a mono "Rendering" label; when it is ready the sweep lifts away (fades out while easing
 * up a few pixels) and the photo underneath settles in. Meaning: "the shot is ready".
 * Place it inside a positioned, clipped box over the content.
 *
 * - Interruptible: each change re-targets a critically damped spring from the current value and velocity.
 * - Reduced motion: a 150ms crossfade, no movement.
 */
export function CurtainReveal({ open, className, delay = 0 }: { open: boolean; className?: string; delay?: number }) {
  const root = useRef<HTMLDivElement>(null);
  const s = useRef<Spring | null>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const apply = (p: number) => {
      // p: 0 covering, 1 gone.
      const el = root.current;
      if (!el) return;
      el.style.opacity = String(Math.max(0, 1 - p));
      el.style.transform = `translateY(${(-p * 12).toFixed(2)}px)`;
      el.style.visibility = p > 0.995 ? "hidden" : "visible";
    };
    if (reduced) {
      s.current?.stop();
      const el = root.current;
      if (el) {
        el.style.transform = "none";
        el.style.visibility = "visible";
        el.style.opacity = open ? "0" : "1";
      }
      return;
    }
    if (!s.current) s.current = spring(0, { damping: 1, response: 0.5 }, apply);
    const t = window.setTimeout(() => s.current?.to(open ? 1 : 0), open ? delay : 0);
    return () => window.clearTimeout(t);
  }, [open, reduced, delay]);

  useEffect(() => () => s.current?.stop(), []);

  return (
    <div ref={root} aria-hidden className={cn("studio-stage pointer-events-none absolute inset-0 z-[3] grid place-items-center transition-opacity duration-150 [border-radius:inherit]", className)}>
      <span className="hud">Rendering</span>
    </div>
  );
}
