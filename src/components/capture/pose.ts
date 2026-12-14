/**
 * Head and body angles from MediaPipe landmarks. Pure (no MediaPipe import), so fixtures can test it.
 * Every angle uses the yaw convention in `src/lib/portrait/captures.ts`: measured on the unmirrored frame,
 * positive = the nose points at the picture's left edge (the person turned to their own right).
 */
import { wrap360 } from "@/lib/portrait/captures";

export type Point = { x: number; y: number; z: number; visibility?: number };

const DEG = 180 / Math.PI;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// FaceLandmarker (478-point mesh) indices.
export const FACE = { noseTip: 1, rightCheek: 234, leftCheek: 454, forehead: 10, chin: 152 } as const;
// PoseLandmarker (33-point) indices. "left"/"right" are the person's own sides.
export const POSE = {
  nose: 0,
  leftEye: 2,
  rightEye: 5,
  leftEar: 7,
  rightEar: 8,
  leftShoulder: 11,
  rightShoulder: 12,
  leftHip: 23,
  rightHip: 24,
  leftAnkle: 27,
  rightAnkle: 28,
} as const;

export type HeadPose = { yaw: number; pitch: number; roll: number };

/**
 * Head pose from FaceLandmarker's facial transformation matrix (4x4 rigid transform from the canonical face model
 * to camera space: x right, y up, the camera looks down -z, so the canonical face's +z axis points out of the
 * face). The flattened data is column-major in MediaPipe's MatrixData; the layout is detected from where the
 * translation sits (the face is always some distance in front of the camera, so its z translation is large).
 */
export function headPoseFromMatrix(data: ArrayLike<number>): HeadPose | null {
  if (!data || data.length < 16) return null;
  const colMajor = Math.abs(data[14]) >= Math.abs(data[11]);
  // r(row, col) of the rotation part.
  const r = (row: number, col: number) => (colMajor ? data[col * 4 + row] : data[row * 4 + col]);
  // Where the face's forward axis (+z of the model) points: the third column.
  const fx = r(0, 2);
  const fy = r(1, 2);
  const fz = r(2, 2);
  if (![fx, fy, fz].every(Number.isFinite)) return null;
  // Nose toward image-right is +x in camera space, which is NEGATIVE yaw in our convention.
  const yaw = Math.atan2(-fx, fz) * DEG;
  const pitch = Math.asin(clamp(fy, -1, 1)) * DEG;
  const roll = Math.atan2(r(1, 0), r(1, 1)) * DEG;
  return { yaw, pitch, roll };
}

/**
 * Head yaw from the 2D mesh alone: how far the nose tip sits from the midpoint of the two cheek edges, as a
 * fraction of half the face width. Rough in magnitude but its sign is unambiguous, so it also sanity-checks the
 * matrix (if a camera or browser reports a mirrored matrix, the landmarks still say which way the nose points).
 */
export function headYawFromLandmarks(lm: readonly Point[]): number | null {
  const nose = lm[FACE.noseTip];
  const a = lm[FACE.rightCheek];
  const b = lm[FACE.leftCheek];
  if (!nose || !a || !b) return null;
  const half = Math.abs(b.x - a.x) / 2;
  if (half < 1e-4) return null;
  const mid = (a.x + b.x) / 2;
  // Nose left of the cheek midpoint in the picture = nose points at the left edge = positive.
  const r = clamp((mid - nose.x) / half, -1, 1);
  return Math.asin(r) * DEG * 1.15; // the nose sits in front of the cheek plane, so the ratio under-reads a little
}

/** Pitch from the mesh: nose tip above or below the forehead-chin midline. Positive = chin up. */
export function headPitchFromLandmarks(lm: readonly Point[]): number | null {
  const nose = lm[FACE.noseTip];
  const top = lm[FACE.forehead];
  const chin = lm[FACE.chin];
  if (!nose || !top || !chin) return null;
  const h = chin.y - top.y;
  if (h < 1e-4) return null;
  // A level face has the nose tip a little below the middle (about 0.58 of the way down).
  const rest = (top.y + chin.y) / 2 + h * 0.08;
  const r = clamp((rest - nose.y) / (h / 2), -1, 1);
  return Math.asin(r) * DEG;
}

/**
 * The head pose to use: the matrix's angles when it agrees with the landmarks on direction, otherwise the
 * landmarks' sign with the matrix's size. Falls back to landmarks only when there is no matrix.
 */
export function headPose(lm: readonly Point[], matrix?: ArrayLike<number> | null): HeadPose | null {
  const fromLm = headYawFromLandmarks(lm);
  const pitchLm = headPitchFromLandmarks(lm);
  const m = matrix ? headPoseFromMatrix(matrix) : null;
  if (!m) return fromLm === null ? null : { yaw: fromLm, pitch: pitchLm ?? 0, roll: 0 };
  if (fromLm !== null && Math.abs(fromLm) > 12 && Math.sign(fromLm) !== Math.sign(m.yaw)) {
    return { yaw: Math.sign(fromLm) * Math.abs(m.yaw), pitch: m.pitch, roll: m.roll };
  }
  return m;
}

/** Face box in normalised image coordinates (0..1), from the mesh. */
export function faceBox(lm: readonly Point[]): { x: number; y: number; w: number; h: number } | null {
  if (!lm.length) return null;
  let x0 = 1,
    y0 = 1,
    x1 = 0,
    y1 = 0;
  for (const p of lm) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

/** Is the face inside the on-screen circle (normalised to the frame) and about the right size? */
export function faceFit(
  box: { x: number; y: number; w: number; h: number },
  circle: { cx: number; cy: number; r: number },
): "ok" | "closer" | "further" | "centre" {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const size = Math.max(box.w, box.h);
  if (Math.hypot(cx - circle.cx, cy - circle.cy) > circle.r * 0.45) return "centre";
  if (size < circle.r * 0.75) return "closer";
  if (size > circle.r * 2.05) return "further";
  return "ok";
}

const vis = (p: Point | undefined) => (p?.visibility ?? 0);

/**
 * Body yaw from PoseLandmarker world landmarks (metres, hip-centred, x right in the picture, y down, z away from
 * the camera). The shoulder line (and the hip line, which is steadier) runs from the right side to the left side
 * of the body; when it points along +x the person faces the camera, when the left side is nearer the camera
 * (smaller z) they have turned to their own right.
 *
 * Seen from behind, pose models often still label the body as if it faced the camera, which swaps left and right
 * and lands 180° off. `faceVisible` (from the image landmarks) settles which hemisphere is true; near the
 * profiles (60..120°) the estimate is kept as is.
 */
export function bodyYaw(world: readonly Point[], image?: readonly Point[] | null): number | null {
  const line = (l: Point | undefined, r: Point | undefined) => (l && r ? { x: l.x - r.x, z: l.z - r.z } : null);
  const sh = line(world[POSE.leftShoulder], world[POSE.rightShoulder]);
  const hp = line(world[POSE.leftHip], world[POSE.rightHip]);
  if (!sh && !hp) return null;
  // Shoulders weigh more: hips are partly hidden by arms in profile, but they steady the reading.
  const x = (sh?.x ?? 0) * 0.65 + (hp?.x ?? 0) * 0.35;
  const z = (sh?.z ?? 0) * 0.65 + (hp?.z ?? 0) * 0.35;
  if (Math.hypot(x, z) < 1e-4) return null;
  let yaw = wrap360(Math.atan2(-z, x) * DEG);
  const seen = image ? faceVisibility(image) : null;
  if (seen !== null) {
    const front = yaw < 60 || yaw > 300;
    const back = yaw > 120 && yaw < 240;
    if ((front && seen < 0.2) || (back && seen > 0.75)) yaw = wrap360(yaw + 180);
  }
  return yaw;
}

/** 0..1: how sure the pose model is that it can see the face (nose and both eyes). */
export function faceVisibility(image: readonly Point[]): number | null {
  const pts = [image[POSE.nose], image[POSE.leftEye], image[POSE.rightEye]];
  if (pts.some((p) => !p || p.visibility === undefined)) return null;
  return (vis(pts[0]) + Math.max(vis(pts[1]), vis(pts[2]))) / 2;
}

/** Is the whole body in the frame, head to feet, with a margin? Returns what is wrong, or "ok". */
export function bodyFit(image: readonly Point[]): "ok" | "no-body" | "feet" | "head" | "closer" | "centre" {
  const nose = image[POSE.nose];
  const la = image[POSE.leftAnkle];
  const ra = image[POSE.rightAnkle];
  const ls = image[POSE.leftShoulder];
  const rs = image[POSE.rightShoulder];
  if (!nose || !ls || !rs) return "no-body";
  if (Math.max(vis(la), vis(ra)) < 0.5 || Math.max(la?.y ?? 2, ra?.y ?? 2) > 0.97) return "feet";
  const top = Math.min(nose.y, ls.y, rs.y) - 0.08; // allow for the crown above the nose
  if (top < 0.01) return "head";
  const feet = Math.max(la?.y ?? 0, ra?.y ?? 0);
  if (feet - top < 0.5) return "closer";
  const cx = (ls.x + rs.x) / 2;
  if (cx < 0.25 || cx > 0.75) return "centre";
  return "ok";
}

/** Body box in normalised coordinates, with a margin, for the crop and the sharpness check. */
export function bodyBox(image: readonly Point[]): { x: number; y: number; w: number; h: number } | null {
  const pts = image.filter((p) => (p.visibility ?? 1) > 0.3);
  if (pts.length < 6) return null;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x0 = Math.max(0, Math.min(...xs) - 0.08);
  const x1 = Math.min(1, Math.max(...xs) + 0.08);
  const y0 = Math.max(0, Math.min(...ys) - 0.12);
  const y1 = Math.min(1, Math.max(...ys) + 0.04);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
