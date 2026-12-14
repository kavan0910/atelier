"use client";
/**
 * Lazy MediaPipe loader for the capture flow. Loaded only on the capture screen (dynamic import), from our own
 * server (see ./runtime.ts). GPU delegate first, CPU when the GPU path fails (older phones, some desktops).
 */
import type { FaceLandmarker, PoseLandmarker } from "@mediapipe/tasks-vision";
import { RUNTIME_BASE } from "./runtime";

export type Detectors = { face?: FaceLandmarker; pose?: PoseLandmarker };

async function fileset() {
  const { FilesetResolver } = await import("@mediapipe/tasks-vision");
  return FilesetResolver.forVisionTasks(RUNTIME_BASE);
}

async function withDelegate<T>(make: (delegate: "GPU" | "CPU") => Promise<T>): Promise<T> {
  try {
    return await make("GPU");
  } catch {
    return make("CPU");
  }
}

export async function loadFaceLandmarker(): Promise<FaceLandmarker> {
  const [{ FaceLandmarker }, files] = await Promise.all([import("@mediapipe/tasks-vision"), fileset()]);
  return withDelegate((delegate) =>
    FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: `${RUNTIME_BASE}/face_landmarker.task`, delegate },
      runningMode: "VIDEO",
      numFaces: 1,
      outputFacialTransformationMatrixes: true,
      outputFaceBlendshapes: false,
    }),
  );
}

export async function loadPoseLandmarker(): Promise<PoseLandmarker> {
  const [{ PoseLandmarker }, files] = await Promise.all([import("@mediapipe/tasks-vision"), fileset()]);
  return withDelegate((delegate) =>
    PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: `${RUNTIME_BASE}/pose_landmarker_full.task`, delegate },
      runningMode: "VIDEO",
      numPoses: 1,
    }),
  );
}
