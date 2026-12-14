/**
 * Guided capture frames: real photos of the person from measured angles, taken on the device by the capture flow
 * (`src/components/capture/**`). Pure and dependency-free: shared by the browser, the API and the portrait service.
 *
 * Yaw convention (both kinds, in degrees): measured on the UNMIRRORED camera frame, in picture terms.
 *   0    the person faces the camera
 *   +90  their nose points at the LEFT edge of the picture (we see their left side), like the `side-left` angle
 *   -90  their nose points at the RIGHT edge of the picture (`side-right`)
 *   180  their back is to the camera
 * Body yaw runs 0..359 (so -90 is 270); face yaw runs -90..90. Turning to your own right gives positive yaw.
 */
import type { Angle } from "./angles";

export type CaptureKind = "face" | "body";

/** One saved frame. `target` is the sector it fills; `yaw` is what was measured when it was taken. */
export type CaptureFrame = {
  /** `${kind}:${target}`, e.g. "face:-30", "body:180". Unique within a set. */
  id: string;
  kind: CaptureKind;
  target: number;
  yaw: number;
  pitch: number | null;
  /** DATA_DIR-relative file path. */
  path: string;
  /** sha256 of the stored bytes (part of the portrait cache key). */
  sha: string;
  /** True when it was taken with the manual "Take photo now" button (yaw is then the target, not measured). */
  manual: boolean;
};

export const FACE_TARGETS = [0, 30, -30, 60, -60, 90, -90] as const;
/** ±90 head turns are hard for some people and cameras: the face step completes without them. */
export const FACE_OPTIONAL: readonly number[] = [90, -90];
export const BODY_TARGETS = [0, 45, 90, 135, 180, 225, 270, 315] as const;

export const captureId = (kind: CaptureKind, target: number) => `${kind}:${target}`;

export function isTarget(kind: CaptureKind, target: number): boolean {
  return (kind === "face" ? (FACE_TARGETS as readonly number[]) : (BODY_TARGETS as readonly number[])).includes(target);
}

/** 0..359 */
export const wrap360 = (deg: number) => ((deg % 360) + 360) % 360;
/** -180..180 */
export const wrap180 = (deg: number) => {
  const w = wrap360(deg);
  return w > 180 ? w - 360 : w;
};
/** Shortest angular distance, 0..180. */
export const angleDistance = (a: number, b: number) => Math.abs(wrap180(a - b));

/** Where the portrait camera sits for each angle, in the yaw convention above (picture-edge naming matches). */
export const ANGLE_YAW: Record<Angle, number> = {
  front: 0,
  "three-quarter-left": 45,
  "side-left": 90,
  back: 180,
  "side-right": 270,
  "three-quarter-right": 315,
};

/** How far a real frame may be from the render angle and still count as "this same angle". */
export const BODY_MATCH_DEG = 30;
export const FACE_MATCH_DEG = 35;

/** The closest frame of one kind to a yaw, within `max` degrees. Ties go to the larger turn (more profile). */
function closest(frames: readonly CaptureFrame[], kind: CaptureKind, yaw: number, max: number): CaptureFrame | null {
  let best: CaptureFrame | null = null;
  let bestD = Infinity;
  for (const f of frames) {
    if (f.kind !== kind) continue;
    const d = angleDistance(f.yaw, yaw);
    if (d > max) continue;
    if (d < bestD - 1e-6 || (Math.abs(d - bestD) < 1e-6 && best && Math.abs(wrap180(f.yaw)) > Math.abs(wrap180(best.yaw)))) {
      best = f;
      bestD = d;
    }
  }
  return best;
}

/**
 * The real frames to send for one portrait angle: the closest body frame, and for side and three-quarter angles
 * the closest face frame (the face is what the image model invents worst in profile). Back uses the real back
 * frame only. Front uses the straight-on frames when they exist.
 */
export function captureRefsFor(angle: Angle, frames: readonly CaptureFrame[]): { body: CaptureFrame | null; face: CaptureFrame | null } {
  const yaw = ANGLE_YAW[angle];
  const body = closest(frames, "body", yaw, BODY_MATCH_DEG);
  if (angle === "back") return { body, face: null };
  // Face frames only exist from -90..90; three-quarter (±45) and side (±90) map straight onto that range.
  const face = closest(frames, "face", wrap180(yaw), FACE_MATCH_DEG);
  return { body, face };
}

/** Stable fingerprint input for the portrait cache: every frame's id and bytes hash, sorted. */
export function capturesFingerprint(frames: readonly CaptureFrame[]): string {
  return frames
    .map((f) => `${f.id}=${f.sha}@${Math.round(f.yaw)}`)
    .sort()
    .join(",");
}

/** Only well-formed frames (the stored JSON is untrusted input). One frame per id; the last one wins. */
export function cleanFrames(v: unknown): CaptureFrame[] {
  if (!Array.isArray(v)) return [];
  const out = new Map<string, CaptureFrame>();
  for (const raw of v) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const kind = r.kind === "face" || r.kind === "body" ? r.kind : null;
    const target = typeof r.target === "number" ? r.target : NaN;
    if (!kind || !isTarget(kind, target)) continue;
    if (typeof r.path !== "string" || !r.path || typeof r.sha !== "string" || !/^[0-9a-f]{64}$/.test(r.sha)) continue;
    const yaw = typeof r.yaw === "number" && Number.isFinite(r.yaw) ? r.yaw : target;
    const pitch = typeof r.pitch === "number" && Number.isFinite(r.pitch) ? r.pitch : null;
    const id = captureId(kind, target);
    out.set(id, { id, kind, target, yaw: kind === "body" ? wrap360(yaw) : Math.max(-120, Math.min(120, yaw)), pitch, path: r.path, sha: r.sha, manual: r.manual === true });
  }
  return [...out.values()];
}

/** Literal label for a frame, for the review screen and screen readers ("turned right" = positive yaw). */
export function targetLabel(kind: CaptureKind, target: number): string {
  const t = kind === "body" ? wrap180(target) : target;
  if (kind === "body" && Math.abs(t) === 180) return "Back";
  if (t === 0) return kind === "face" ? "Straight on" : "Front";
  return `Turned ${Math.abs(t)}° ${t > 0 ? "right" : "left"}`;
}
