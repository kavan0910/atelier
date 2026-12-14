/**
 * Portrait cost plan: which model and size each angle renders at, and which angles are mirrored instead of
 * rendered. Pure (env passed in) so tests can count calls for each quality.
 *
 * Economy (default): front on the portrait model at 1K; the other angles on the cheaper angle model at 1K with
 * lean references; side-right and three-quarter-right are the left renders flipped (no call); nothing is
 * prefetched; a frame turns 2K only when you zoom in on it. A full turn: 4 renders (front, three-quarter left,
 * left side, back), usually 1 (front only).
 * Best: every angle on the portrait model at 2K, rendered separately, the front's two neighbours prefetched.
 *
 * Env overrides: ATELIER_PORTRAIT_QUALITY (default when the person hasn't picked), GEMINI_PORTRAIT_MODEL,
 * GEMINI_PORTRAIT_ANGLE_MODEL (Economy angles), ATELIER_PORTRAIT_SIZE (Economy size, 1K), ATELIER_PORTRAIT_MIRROR
 * (0 renders the right side in Economy too), ATELIER_PORTRAIT_PREFETCH (1 prefetches in Economy too),
 * ATELIER_PORTRAIT_LEAN_REFS (0 sends every reference photo in Economy).
 */
import type { Angle } from "./angles";

export type PortraitQuality = "economy" | "best";
export type PortraitSize = "1K" | "2K" | "4K";
type Env = Record<string, string | undefined>;

export type PortraitPlan = {
  quality: PortraitQuality;
  /** Size every angle renders at first. */
  size: PortraitSize;
  frontModel: string;
  angleModel: string;
  /** Right-facing angles are the left render flipped. */
  mirrorRight: boolean;
  /** The viewer renders the front's neighbours ahead of time. */
  prefetch: boolean;
  /** A frame can be re-made at 2K when you zoom in (false when it already is 2K). */
  sharpenOnZoom: boolean;
  /** Non-front angles send only the canonical front plus the closest real photos (each input image is billed). */
  leanRefs: boolean;
};

/** Right-facing angles and the left render they mirror. */
export const MIRROR_OF: Partial<Record<Angle, Angle>> = { "side-right": "side-left", "three-quarter-right": "three-quarter-left" };

const flag = (v: string | undefined, fallback: boolean) => {
  const s = v?.trim().toLowerCase();
  if (!s) return fallback;
  return !(s === "0" || s === "off" || s === "false" || s === "no");
};

export function isQuality(v: unknown): v is PortraitQuality {
  return v === "economy" || v === "best";
}

/** The person's setting, else ATELIER_PORTRAIT_QUALITY, else Economy. */
export function portraitQuality(setting: string | null | undefined, env: Env = {}): PortraitQuality {
  if (isQuality(setting)) return setting;
  const fromEnv = env.ATELIER_PORTRAIT_QUALITY?.trim().toLowerCase();
  return isQuality(fromEnv) ? fromEnv : "economy";
}

export function portraitPlan(quality: PortraitQuality, models: { portrait: string; angle: string }, env: Env = {}): PortraitPlan {
  if (quality === "best") {
    return { quality, size: "2K", frontModel: models.portrait, angleModel: models.portrait, mirrorRight: false, prefetch: true, sharpenOnZoom: false, leanRefs: false };
  }
  const raw = env.ATELIER_PORTRAIT_SIZE?.trim().toUpperCase();
  const size: PortraitSize = raw === "2K" || raw === "4K" ? raw : "1K";
  return {
    quality,
    size,
    frontModel: models.portrait,
    angleModel: models.angle,
    mirrorRight: flag(env.ATELIER_PORTRAIT_MIRROR, true),
    prefetch: flag(env.ATELIER_PORTRAIT_PREFETCH, false),
    sharpenOnZoom: size === "1K",
    leanRefs: flag(env.ATELIER_PORTRAIT_LEAN_REFS, true),
  };
}

/** The angle actually rendered for `angle` under this plan (the left one when the right is mirrored). */
export function sourceAngle(plan: Pick<PortraitPlan, "mirrorRight">, angle: Angle): Angle {
  return plan.mirrorRight ? (MIRROR_OF[angle] ?? angle) : angle;
}

/** Image calls for a full turn of one look (all six angles), from nothing cached. */
export function rendersPerTurn(plan: Pick<PortraitPlan, "mirrorRight">): number {
  return plan.mirrorRight ? 4 : 6;
}
