"use client";
import { useCallback, useEffect, useRef } from "react";
import { useReducedMotion } from "@/components/shell/motion-prefs";
import { SPRINGS, spring, type Spring } from "./spring";

/**
 * Hanger swing: the card rotates a few degrees from its hook and settles (an under-damped spring).
 * Each push ADDS velocity to whatever the hanger is already doing, so repeated presses never restart or jump.
 * Reduced motion: no swing at all.
 *
 *   const swing = useSwing<HTMLDivElement>();
 *   <div ref={swing.ref} onPointerDown={swing.push} onPointerEnter={swing.nudge}>…</div>
 */
export function useSwing<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const s = useRef<Spring | null>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const el = ref.current;
    if (!el || reduced) return;
    s.current = spring(0, SPRINGS.swing, (deg) => {
      el.style.rotate = Math.abs(deg) < 0.01 ? "" : `${deg.toFixed(3)}deg`;
    });
    return () => {
      s.current?.stop();
      el.style.rotate = "";
      s.current = null;
    };
  }, [reduced]);

  /** Pointer-down push: swings away from where it was pressed (left half swings right, and vice versa). */
  const push = useCallback((e: { clientX: number; currentTarget: Element }) => {
    const sp = s.current;
    if (!sp) return;
    const r = e.currentTarget.getBoundingClientRect();
    const side = (e.clientX - (r.left + r.width / 2)) / (r.width / 2 || 1); // -1 … 1
    sp.to(0);
    sp.impulse(-Math.sign(side || 0.3) * (22 + 26 * Math.min(1, Math.abs(side))));
  }, []);

  /** A gentle nudge (hover on fine pointers, or a garment being put back). */
  const nudge = useCallback((e?: { pointerType?: string }) => {
    if (e?.pointerType && e.pointerType !== "mouse") return;
    const sp = s.current;
    if (!sp) return;
    sp.to(0);
    sp.impulse(Math.abs(sp.velocity) > 5 ? 0 : 14);
  }, []);

  return { ref, push, nudge };
}
