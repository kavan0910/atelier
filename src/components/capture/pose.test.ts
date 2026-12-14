import { describe, expect, it } from "vitest";
import { FACE, POSE, bodyFit, bodyYaw, faceFit, headPose, headPoseFromMatrix, headYawFromLandmarks, type Point } from "./pose";

const rad = (d: number) => (d * Math.PI) / 180;

/** A rigid transform (rotate about y by `deg`, then pitch about x), face 50 cm in front of the camera. */
function matrix(yawCamDeg: number, pitchDeg = 0, layout: "col" | "row" = "col"): number[] {
  const cy = Math.cos(rad(yawCamDeg)),
    sy = Math.sin(rad(yawCamDeg));
  const cp = Math.cos(rad(pitchDeg)),
    sp = Math.sin(rad(pitchDeg));
  // R = Ry * Rx (rows)
  const R = [
    [cy, sy * sp, sy * cp],
    [0, cp, -sp],
    [-sy, cy * sp, cy * cp],
  ];
  const t = [0, 0, -50];
  const M = [
    [...R[0], t[0]],
    [...R[1], t[1]],
    [...R[2], t[2]],
    [0, 0, 0, 1],
  ];
  const out: number[] = [];
  for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) out.push(layout === "col" ? M[b][a] : M[a][b]);
  return out;
}

function faceMesh(noseX: number, cheeks: [number, number] = [0.4, 0.6]): Point[] {
  const lm: Point[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  lm[FACE.rightCheek] = { x: cheeks[0], y: 0.5, z: 0 };
  lm[FACE.leftCheek] = { x: cheeks[1], y: 0.5, z: 0 };
  lm[FACE.noseTip] = { x: noseX, y: 0.5, z: -0.05 };
  lm[FACE.forehead] = { x: 0.5, y: 0.35, z: 0 };
  lm[FACE.chin] = { x: 0.5, y: 0.65, z: 0 };
  return lm;
}

describe("head pose", () => {
  it("reads yaw from the transformation matrix in picture terms (nose to the picture's left = positive)", () => {
    // Forward axis = (sin θ, 0, cos θ): θ = -40 points the nose at image-left.
    expect(headPoseFromMatrix(matrix(-40))!.yaw).toBeCloseTo(40, 4);
    expect(headPoseFromMatrix(matrix(25))!.yaw).toBeCloseTo(-25, 4);
    expect(headPoseFromMatrix(matrix(0))!.yaw).toBeCloseTo(0, 4);
  });

  it("detects row-major data from where the translation sits", () => {
    expect(headPoseFromMatrix(matrix(-60, 0, "row"))!.yaw).toBeCloseTo(60, 4);
  });

  it("reads pitch (chin up = positive)", () => {
    expect(headPoseFromMatrix(matrix(0, -15))!.pitch).toBeCloseTo(15, 4);
  });

  it("rejects short or broken data", () => {
    expect(headPoseFromMatrix([1, 2, 3])).toBeNull();
  });

  it("estimates yaw from the mesh: nose left of the cheek midpoint means a positive turn", () => {
    expect(headYawFromLandmarks(faceMesh(0.5))).toBeCloseTo(0, 5);
    expect(headYawFromLandmarks(faceMesh(0.45))!).toBeGreaterThan(20);
    expect(headYawFromLandmarks(faceMesh(0.56))!).toBeLessThan(-20);
  });

  it("trusts the landmarks' direction when a mirrored matrix disagrees", () => {
    const p = headPose(faceMesh(0.44), matrix(30))!; // matrix says -30, mesh says clearly positive
    expect(p.yaw).toBeCloseTo(30, 4);
    const q = headPose(faceMesh(0.44), matrix(-30))!;
    expect(q.yaw).toBeCloseTo(30, 4);
  });

  it("checks the face against the circle", () => {
    const c = { cx: 500, cy: 500, r: 200 };
    expect(faceFit({ x: 400, y: 380, w: 200, h: 260 }, c)).toBe("ok");
    expect(faceFit({ x: 470, y: 470, w: 60, h: 70 }, c)).toBe("closer");
    expect(faceFit({ x: 100, y: 380, w: 200, h: 260 }, c)).toBe("centre");
    expect(faceFit({ x: 250, y: 200, w: 500, h: 600 }, c)).toBe("further");
  });
});

/** World landmarks for a body turned `deg` (our convention) with shoulders 40 cm and hips 30 cm wide. */
function body(deg: number, faceVis: number): { world: Point[]; image: Point[] } {
  const world: Point[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }));
  const image: Point[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }));
  // The right→left line is (cos θ, -sin θ) in (x, z): at θ=90 the left side is nearer the camera.
  const put = (l: number, r: number, half: number) => {
    const dx = Math.cos(rad(deg)) * half,
      dz = -Math.sin(rad(deg)) * half;
    world[l] = { x: dx, y: 0, z: dz };
    world[r] = { x: -dx, y: 0, z: -dz };
  };
  put(POSE.leftShoulder, POSE.rightShoulder, 0.2);
  put(POSE.leftHip, POSE.rightHip, 0.15);
  for (const i of [POSE.nose, POSE.leftEye, POSE.rightEye]) image[i] = { ...image[i], visibility: faceVis };
  return { world, image };
}

describe("body yaw", () => {
  it.each([0, 45, 90, 135, 180, 225, 270, 315])("reads %i°", (deg) => {
    const faceVis = deg <= 60 || deg >= 300 ? 0.95 : deg >= 120 && deg <= 240 ? 0.05 : 0.5;
    const { world, image } = body(deg, faceVis);
    const y = bodyYaw(world, image)!;
    expect(Math.min(Math.abs(y - deg), 360 - Math.abs(y - deg))).toBeLessThan(0.5);
  });

  it("fixes a back view the model labelled as a front view (left and right swapped)", () => {
    const swapped = body(30, 0.05); // true 210°: we only see the back, but the labels say front
    expect(bodyYaw(swapped.world, swapped.image)).toBeCloseTo(210, 3);
  });

  it("fixes the opposite mistake: a face clearly visible but a back-hemisphere reading", () => {
    const b = body(170, 0.95);
    expect(bodyYaw(b.world, b.image)).toBeCloseTo(350, 3);
  });

  it("leaves near-profile readings alone (the face is half visible there)", () => {
    const b = body(95, 0.1);
    expect(bodyYaw(b.world, b.image)).toBeCloseTo(95, 3);
  });

  it("checks head-to-feet framing", () => {
    const img: Point[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }));
    img[POSE.nose] = { x: 0.5, y: 0.15, z: 0, visibility: 0.9 };
    img[POSE.leftShoulder] = { x: 0.55, y: 0.25, z: 0, visibility: 0.9 };
    img[POSE.rightShoulder] = { x: 0.45, y: 0.25, z: 0, visibility: 0.9 };
    img[POSE.leftAnkle] = { x: 0.52, y: 0.9, z: 0, visibility: 0.9 };
    img[POSE.rightAnkle] = { x: 0.48, y: 0.9, z: 0, visibility: 0.9 };
    expect(bodyFit(img)).toBe("ok");
    expect(bodyFit(img.map((p, i) => (i === POSE.leftAnkle || i === POSE.rightAnkle ? { ...p, visibility: 0.1 } : p)))).toBe("feet");
    expect(bodyFit(img.map((p, i) => (i === POSE.nose ? { ...p, y: 0.03 } : p)))).toBe("head");
  });
});
