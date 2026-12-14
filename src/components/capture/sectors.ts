/**
 * Sector filling and best-frame selection for the guided capture. Pure: the camera loop feeds it one measured
 * sample per analysed frame and it says whether that frame is the best one yet for its sector. Immutable updates,
 * so React state can hold the tracker directly.
 */
import { BODY_TARGETS, FACE_OPTIONAL, FACE_TARGETS, angleDistance, type CaptureKind, wrap180 } from "@/lib/portrait/captures";

export type Candidate = {
  frameId: string;
  score: number;
  yaw: number;
  pitch: number | null;
  sharpness: number;
  brightness: number;
  manual: boolean;
};

export type Sector = { target: number; hits: number; filled: boolean; optional: boolean; best: Candidate | null };
export type Tracker = { kind: CaptureKind; sectors: Sector[] };

/** Qualifying frames a sector needs before it counts as filled (a short hold, so one lucky frame isn't enough). */
export const HITS_TO_FILL: Record<CaptureKind, number> = { face: 4, body: 3 };

/** Brightness (mean luma 0..255) that counts as usable. */
export const LIGHT = { min: 55, max: 215 } as const;
/** Below this Laplacian variance the frame is too soft (motion blur or focus). Measured on a 160px-wide crop. */
export const MIN_SHARPNESS = 18;
/** Faster than this (degrees per second) the frame is likely smeared. */
export const MAX_SPEED: Record<CaptureKind, number> = { face: 70, body: 55 };
export const MAX_PITCH = 20;

export function tolerance(kind: CaptureKind, target: number): number {
  if (kind === "body") return 16;
  return Math.abs(target) === 90 ? 16 : 11;
}

export function createTracker(kind: CaptureKind): Tracker {
  const targets: readonly number[] = kind === "face" ? FACE_TARGETS : BODY_TARGETS;
  return {
    kind,
    sectors: targets.map((target) => ({ target, hits: 0, filled: false, optional: kind === "face" && FACE_OPTIONAL.includes(target), best: null })),
  };
}

const dist = (kind: CaptureKind, a: number, b: number) => (kind === "body" ? angleDistance(a, b) : Math.abs(a - b));

/** The sector a yaw falls in, if any. */
export function sectorFor(t: Tracker, yaw: number): Sector | null {
  let best: Sector | null = null;
  let bestD = Infinity;
  for (const s of t.sectors) {
    const d = dist(t.kind, yaw, s.target);
    if (d <= tolerance(t.kind, s.target) && d < bestD) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

export type Sample = {
  frameId: string;
  yaw: number;
  pitch: number | null;
  /** Laplacian variance of the subject crop. */
  sharpness: number;
  /** Mean luma 0..255 of the subject crop. */
  brightness: number;
  /** Degrees per second of turn since the previous sample. */
  speed: number;
  /** Subject framed correctly (face in the circle / whole body in frame). */
  framed: boolean;
};

export type Problem = "framing" | "dark" | "bright" | "blur" | "fast" | "pitch" | null;

/** Why a sample can't be used, or null when it can. Order = what the person should fix first. */
export function problemWith(kind: CaptureKind, s: Sample): Problem {
  if (!s.framed) return "framing";
  if (s.brightness < LIGHT.min) return "dark";
  if (s.brightness > LIGHT.max) return "bright";
  if (kind === "face" && s.pitch !== null && Math.abs(s.pitch) > MAX_PITCH) return "pitch";
  if (s.speed > MAX_SPEED[kind]) return "fast";
  if (s.sharpness < MIN_SHARPNESS) return "blur";
  return null;
}

/**
 * Quality score for a usable frame: sharper is better (log scale, it saturates), mid-range light is better,
 * closer to the sector centre is better, stiller is better. Comparable only within one sector.
 */
export function scoreSample(kind: CaptureKind, target: number, s: Sample): number {
  const sharp = Math.log1p(Math.max(0, s.sharpness));
  const light = 1 - Math.min(1, Math.abs(s.brightness - 135) / 110) * 0.5;
  const aim = 1 - (dist(kind, s.yaw, target) / tolerance(kind, target)) * 0.4;
  const still = 1 - Math.min(1, s.speed / MAX_SPEED[kind]) * 0.3;
  return sharp * light * aim * still;
}

export type OfferResult = { tracker: Tracker; target: number | null; keep: boolean; justFilled: boolean; problem: Problem };

/**
 * Feed one sample. `keep` = this frame is now the best for its sector, so the caller should store its pixels
 * under `frameId` (and may drop the previous best). Filled sectors still accept better frames.
 */
export function offer(t: Tracker, s: Sample): OfferResult {
  const sector = sectorFor(t, s.yaw);
  const problem = problemWith(t.kind, s);
  if (!sector || problem) return { tracker: t, target: sector?.target ?? null, keep: false, justFilled: false, problem };
  const score = scoreSample(t.kind, sector.target, s);
  const keep = !sector.best || (!sector.best.manual && score > sector.best.score);
  const hits = sector.hits + 1;
  const filled = sector.filled || hits >= HITS_TO_FILL[t.kind];
  const best: Candidate | null = keep
    ? { frameId: s.frameId, score, yaw: s.yaw, pitch: s.pitch, sharpness: s.sharpness, brightness: s.brightness, manual: false }
    : sector.best;
  const next: Sector = { ...sector, hits, filled, best };
  return {
    tracker: { ...t, sectors: t.sectors.map((x) => (x === sector ? next : x)) },
    target: sector.target,
    keep,
    justFilled: filled && !sector.filled,
    problem: null,
  };
}

/** The manual fallback: "Take photo now" for a chosen sector. A manual frame wins until it's retaken. */
export function setManual(t: Tracker, target: number, frameId: string, measuredYaw: number | null): Tracker {
  return {
    ...t,
    sectors: t.sectors.map((s) =>
      s.target === target
        ? {
            ...s,
            hits: HITS_TO_FILL[t.kind],
            filled: true,
            best: { frameId, score: Infinity, yaw: measuredYaw ?? target, pitch: null, sharpness: 0, brightness: 0, manual: true },
          }
        : s,
    ),
  };
}

/** Retake: empty one sector (or all) so the camera fills it again. */
export function clearSector(t: Tracker, target?: number): Tracker {
  return { ...t, sectors: t.sectors.map((s) => (target === undefined || s.target === target ? { ...s, hits: 0, filled: false, best: null } : s)) };
}

export const requiredDone = (t: Tracker) => t.sectors.every((s) => s.filled || s.optional);
export const allDone = (t: Tracker) => t.sectors.every((s) => s.filled);
export const filledCount = (t: Tracker) => t.sectors.filter((s) => s.filled).length;
/** Frame ids the tracker still needs (everything else can be freed). */
export const liveFrameIds = (t: Tracker) => new Set(t.sectors.map((s) => s.best?.frameId).filter((x): x is string => Boolean(x)));

export type Guidance = { text: string; tone: "move" | "hold" | "fix" | "done" };

const PROBLEM_TEXT: Record<Exclude<Problem, null | "framing">, string> = {
  dark: "It's too dark. Face a window or turn on a light.",
  bright: "Too bright. Move away from direct sun or a bare bulb.",
  blur: "Hold still for a moment so the photo is sharp.",
  fast: "Slower. Turn a little more slowly.",
  pitch: "Keep your chin level.",
};

/**
 * What to tell the person now. Face: aim for the nearest empty sector. Body: keep turning one way (to your
 * right) so the turn goes all the way round; the next empty sector in that direction comes next.
 */
export function guidance(t: Tracker, now: { yaw: number | null; problem: Problem; framingText?: string }, pitch?: number | null): Guidance {
  if (allDone(t)) return { text: "All angles captured.", tone: "done" };
  if (now.yaw === null) return { text: now.framingText ?? (t.kind === "face" ? "Bring your face into the circle." : "Step back until your whole body is in the frame."), tone: "fix" };
  if (now.problem === "framing") return { text: now.framingText ?? "Move into the frame.", tone: "fix" };
  if (now.problem === "pitch" && pitch != null) return { text: pitch > 0 ? "Lower your chin a little." : "Lift your chin a little.", tone: "fix" };
  if (now.problem) return { text: PROBLEM_TEXT[now.problem], tone: "fix" };

  const empty = t.sectors.filter((s) => !s.filled && (!s.optional || requiredDone(t)));
  if (!empty.length) return { text: "All angles captured.", tone: "done" };
  const here = sectorFor(t, now.yaw);
  if (here && !here.filled) return { text: "Hold still.", tone: "hold" };

  if (t.kind === "body") {
    // Next empty sector going right (increasing yaw).
    const ahead = empty.map((s) => (s.target - now.yaw! + 360) % 360).sort((a, b) => a - b)[0];
    return { text: ahead > 60 ? "Keep turning slowly to your right." : "Turn slowly to your right.", tone: "move" };
  }
  const next = [...empty].sort((a, b) => Math.abs(a.target - now.yaw!) - Math.abs(b.target - now.yaw!))[0];
  const delta = next.target - now.yaw;
  const side = delta > 0 ? "right" : "left";
  if (next.optional) return { text: `Turn all the way to your ${side} if you can.`, tone: "move" };
  return { text: Math.abs(delta) > 22 ? `Turn slowly to your ${side}.` : `Turn a little more to your ${side}.`, tone: "move" };
}

/** Angular speed between two samples, degrees per second. */
export function turnSpeed(kind: CaptureKind, prevYaw: number | null, yaw: number, dtMs: number): number {
  if (prevYaw === null || dtMs <= 0) return 0;
  const d = kind === "body" ? Math.abs(wrap180(yaw - prevYaw)) : Math.abs(yaw - prevYaw);
  return (d / dtMs) * 1000;
}
