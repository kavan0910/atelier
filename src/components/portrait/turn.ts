/**
 * Pure turn math for the portrait viewer. Position `p` is a continuous frame index: 0 = front, 1 = the next angle in
 * the turn order, and so on; it wraps every N frames so the person can be turned all the way round.
 */
import { project } from "@/components/room/spring";

export const mod = (x: number, n: number) => ((x % n) + n) % n;

/** Nearest frame that exists, searching outward from `i` (prefers the frame towards front on a tie). */
export function effectiveFrame(i: number, has: readonly boolean[]): number | null {
  const n = has.length;
  const k = mod(i, n);
  if (has[k]) return k;
  for (let d = 1; d <= n / 2; d++) {
    const back = mod(k - d, n);
    const fwd = mod(k + d, n);
    const backDist = Math.min(back, n - back);
    const fwdDist = Math.min(fwd, n - fwd);
    const order = backDist <= fwdDist ? [back, fwd] : [fwd, back];
    for (const j of order) if (has[j]) return j;
  }
  return null;
}

export type Blend = {
  /** Frame drawn underneath at full opacity. */
  under: number;
  /** Frame drawn over it at `t` opacity (same as `under` when both resolve to one image). */
  over: number;
  t: number;
  /** 0..1: how much of what's on screen is a stand-in for a frame that isn't rendered yet. */
  missing: number;
};

/** Which two images to show for position `p` and how far the crossfade between them has gone. */
export function blendAt(p: number, has: readonly boolean[]): Blend | null {
  const n = has.length;
  const a = Math.floor(p);
  const t = p - a;
  const ea = effectiveFrame(a, has);
  const eb = effectiveFrame(a + 1, has);
  if (ea == null || eb == null) return null;
  const missing = (has[mod(a, n)] ? 0 : 1 - t) + (has[mod(a + 1, n)] ? 0 : t);
  return { under: ea, over: eb, t: ea === eb ? 0 : t, missing };
}

/**
 * Where a drag release comes to rest, in frames. Velocity is in frames per second; the flick is projected with
 * Apple's deceleration curve and capped at two frames from where the drag started (`from`), so a hard flick doesn't
 * spin past angles that each cost a render.
 */
export function restingFrame(p: number, velocity: number, pxPerFrame: number, from = p): number {
  const projected = p + project(velocity * pxPerFrame) / pxPerFrame;
  const target = Math.round(projected);
  const start = Math.round(from);
  return Math.max(start - 2, Math.min(start + 2, target));
}
