/**
 * The on-device tracking runtime (MediaPipe Tasks Vision, Apache-2.0). Everything is served by our own server
 * from `/api/profile/captures/runtime/<version>/<file>`: the WASM from node_modules, the models downloaded once
 * by the server into the data folder and checked against these hashes. The browser never talks to a third party,
 * and camera frames never leave the device while capturing.
 */
export const MEDIAPIPE_VERSION = "1.2.3";

export const RUNTIME_BASE = `/api/profile/captures/runtime/${MEDIAPIPE_VERSION}`;

export const MODELS = {
  "face_landmarker.task": {
    url: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
    sha256: "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff",
    bytes: 3_758_596,
  },
  "pose_landmarker_full.task": {
    url: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task",
    sha256: "5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1",
    bytes: 9_398_198,
  },
} as const;
export type ModelFile = keyof typeof MODELS;

export const WASM_FILES = ["vision_wasm_internal.js", "vision_wasm_internal.wasm"] as const;
