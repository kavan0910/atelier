"use client";
import { useCallback, useEffect, useState } from "react";

export type Facing = "user" | "environment";
export type CameraStatus =
  | { kind: "starting" }
  | { kind: "live"; facing: Facing; width: number; height: number }
  | { kind: "denied" }
  | { kind: "none" }
  | { kind: "insecure" }
  | { kind: "error"; message: string };

/** What went wrong, from a getUserMedia error. Pure, for tests and the error screens. */
export function cameraError(e: unknown): CameraStatus {
  const name = e && typeof e === "object" && "name" in e ? String((e as { name: unknown }).name) : "";
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") return { kind: "denied" };
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") return { kind: "none" };
  if (name === "NotReadableError" || name === "TrackStartError") return { kind: "error", message: "The camera is busy in another app or tab. Close it there and try again." };
  return { kind: "error", message: "The camera didn't start. Try again." };
}

/**
 * Opens the camera while `enabled`, with the facing asked for (falls back to any camera when that one doesn't
 * exist, e.g. a laptop without a rear camera). Stops every track on unmount, on a facing change and when the
 * page is hidden, so the camera light never stays on behind the app. The caller attaches `stream` to its video.
 */
export function useCamera(facing: Facing, enabled: boolean, quality: "face" | "body") {
  const [status, setStatus] = useState<CameraStatus>({ kind: "starting" });
  const [stream, setStream] = useState<{ stream: MediaStream; facing: Facing } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);

  useEffect(() => {
    if (!enabled) return;
    const run = { cancelled: false, current: null as MediaStream | null };
    const stop = () => {
      run.current?.getTracks().forEach((t) => t.stop());
      run.current = null;
      setStream(null);
    };
    const start = async () => {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setStatus({ kind: window.isSecureContext ? "none" : "insecure" });
        return;
      }
      setStatus({ kind: "starting" });
      const size = quality === "face" ? { width: { ideal: 1280 }, height: { ideal: 960 } } : { width: { ideal: 1920 }, height: { ideal: 1080 } };
      let s: MediaStream;
      try {
        s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, ...size } });
      } catch (e) {
        const st = cameraError(e);
        if (st.kind !== "none") return void (!run.cancelled && setStatus(st));
        try {
          s = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
        } catch (e2) {
          return void (!run.cancelled && setStatus(cameraError(e2)));
        }
      }
      if (run.cancelled) return s.getTracks().forEach((t) => t.stop());
      run.current = s;
      const fm = s.getVideoTracks()[0]?.getSettings().facingMode;
      setStream({ stream: s, facing: fm === "environment" ? "environment" : fm === "user" ? "user" : facing });
      setStatus({ kind: "starting" });
    };
    void start();
    const onHide = () => {
      if (document.hidden) stop();
      else if (!run.current) void start();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      run.cancelled = true;
      document.removeEventListener("visibilitychange", onHide);
      stop();
    };
  }, [facing, enabled, quality, attempt]);

  /** The caller reports the video's size once frames arrive. */
  const playing = useCallback((width: number, height: number, f: Facing) => setStatus({ kind: "live", facing: f, width, height }), []);

  return { status, stream, retry, playing };
}

/** Keep the screen awake while capturing (the body turn takes a minute, away from the phone). */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let done = false;
    navigator.wakeLock
      .request("screen")
      .then((l) => (done ? void l.release() : (lock = l)))
      .catch(() => {});
    return () => {
      done = true;
      void lock?.release().catch(() => {});
    };
  }, [active]);
}
