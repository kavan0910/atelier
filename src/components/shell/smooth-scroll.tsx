"use client";
import type Lenis from "lenis";
import type { ReactNode } from "react";

/**
 * Smooth scroll is OFF: the app uses native scrolling.
 *
 * Why: Lenis smooths the wheel by interpolating toward the target, which adds latency between input and
 * movement (the opposite of 1:1 response), fights nested scrollers (sheets, rails with scroll-snap) that each
 * need `data-lenis-prevent`, and does nothing for touch (where we had syncTouch off anyway). Native scrolling is
 * already smooth on every device we target, keeps momentum and rubber-banding on iOS, and respects reduced
 * motion for free.
 *
 * `SmoothScroll` and `useLenis()` stay exported so existing callers (`lenis?.stop()`) keep compiling; useLenis
 * always returns null now.
 */
export function useLenis(): Lenis | null {
  return null;
}

export function SmoothScroll({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
