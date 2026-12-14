"use client";
/**
 * One live capture step. Face: front camera, the face in a circle, a ring fills as the head turns. Body: the
 * phone propped up a few metres away, the person turns slowly in place and a dial fills by 45° sectors.
 * Every analysed frame is measured on the device (MediaPipe landmarks, sharpness, brightness, turn speed); the
 * best frame per sector is kept in memory as a JPEG blob. Nothing is uploaded here.
 *
 * Fallbacks: the tracker can't load (or the person prefers it) → manual mode, a "Take photo now" button per
 * angle. Camera denied, missing or busy → a clear screen with what to do.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FaceLandmarker, PoseLandmarker } from "@mediapipe/tasks-vision";
import { targetLabel, type CaptureKind } from "@/lib/portrait/captures";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Spinner } from "@/components/ui/spinner";
import { CropCorners } from "@/components/studio";
import { BodyDial, FaceRing } from "./dials";
import { frameQuality } from "./image-quality";
import { bodyBox, bodyFit, bodyYaw, faceBox, faceFit, headPose, type Point } from "./pose";
import {
  allDone,
  clearSector,
  filledCount,
  guidance,
  liveFrameIds,
  offer,
  requiredDone,
  setManual,
  turnSpeed,
  type Problem,
  type Tracker,
} from "./sectors";
import { useCamera, useWakeLock, type Facing } from "./use-camera";
import { loadFaceLandmarker, loadPoseLandmarker } from "./vision";

type Box = { x: number; y: number; w: number; h: number };
type Live = { yaw: number | null; pitch: number | null; problem: Problem; framingText?: string };

const FACE_FIT_TEXT = { centre: "Center your face in the circle.", closer: "Move a little closer.", further: "Move back a little." } as const;
const BODY_FIT_TEXT = {
  "no-body": "Step into the frame so the camera sees all of you.",
  feet: "Step back until your feet are in the frame.",
  head: "Step back, or tilt the phone up, until your head is in the frame.",
  closer: "Come a little closer to the phone.",
  centre: "Move to the middle of the frame.",
} as const;
const ANALYSE_EVERY_MS = 66; // about 15 analysed frames a second
const BODY_COUNTDOWN = 5;

export type StepProps = {
  kind: CaptureKind;
  initial: Tracker;
  /** Shared store of kept frames (frameId → JPEG). The step adds to it and drops frames it no longer needs. */
  frames: Map<string, Blob>;
  /** Retake one sector only: the step ends as soon as it is filled again. */
  focus: number | null;
  onDone: (t: Tracker) => void;
  onBack: () => void;
};

let frameSeq = 0;
const nextFrameId = (kind: CaptureKind) => `${kind}-${Date.now().toString(36)}-${(frameSeq++).toString(36)}`;

/** A crop around the subject, in video pixels. Face: a 4:5 portrait crop with room for hair, ears and neck. */
function cropFor(kind: CaptureKind, box: Box | null, vw: number, vh: number) {
  if (!box || kind === "body") return { sx: 0, sy: 0, sw: vw, sh: vh };
  const cx = (box.x + box.w / 2) * vw;
  const cy = (box.y + box.h / 2) * vh;
  let sh = Math.max(box.h * vh * 2.1, 320);
  let sw = sh * 0.8;
  if (sw > vw) {
    sw = vw;
    sh = sw / 0.8;
  }
  if (sh > vh) {
    sh = vh;
    sw = sh * 0.8;
  }
  const sx = Math.max(0, Math.min(vw - sw, cx - sw / 2));
  const sy = Math.max(0, Math.min(vh - sh, cy - sh * 0.46));
  return { sx, sy, sw, sh };
}

export function CaptureStep({ kind, initial, frames, focus, onDone, onBack }: StepProps) {
  const video = useRef<HTMLVideoElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const circle = useRef<HTMLDivElement>(null);
  const [facing, setFacing] = useState<Facing>("user");
  const { status, stream, retry, playing } = useCamera(facing, true, kind);

  // Attach the stream to the preview; report "live" once frames arrive.
  useEffect(() => {
    const v = video.current;
    if (!v || !stream) return;
    v.srcObject = stream.stream;
    const ready = () => v.videoWidth && playing(v.videoWidth, v.videoHeight, stream.facing);
    v.addEventListener("loadedmetadata", ready);
    v.play().then(ready, () => {
      /* a muted inline video may autoplay; a rare refusal still shows frames once tapped */
    });
    return () => {
      v.removeEventListener("loadedmetadata", ready);
      v.srcObject = null;
    };
  }, [stream, playing]);
  const live = status.kind === "live";
  const mirrored = live && status.facing === "user";

  const [detector, setDetector] = useState<{ state: "loading" } | { state: "ready"; face?: FaceLandmarker; pose?: PoseLandmarker } | { state: "failed" }>({ state: "loading" });
  const [manual, setManualMode] = useState(false);
  const [tracker, setTracker] = useState<Tracker>(() => (focus === null ? initial : clearSector(initial, focus)));
  const trackerRef = useRef(tracker);
  const [now, setNow] = useState<Live>({ yaw: null, pitch: null, problem: null });
  const [announce, setAnnounce] = useState("");
  const [countdown, setCountdown] = useState<number | null>(null);
  const [armed, setArmed] = useState(kind === "face");
  const [pickedTarget, setPickedTarget] = useState<number>(() => focus ?? initial.sectors.find((s) => !s.filled)?.target ?? initial.sectors[0].target);
  const lastBox = useRef<Box | null>(null);
  const lastYaw = useRef<number | null>(null);
  const finished = useRef(false);

  useWakeLock(live);

  // Load the tracker for this step (cached by the browser after the first time).
  useEffect(() => {
    let cancelled = false;
    let made: FaceLandmarker | PoseLandmarker | null = null;
    (kind === "face" ? loadFaceLandmarker() : loadPoseLandmarker())
      .then((d) => {
        made = d;
        if (cancelled) return d.close();
        setDetector(kind === "face" ? { state: "ready", face: d as FaceLandmarker } : { state: "ready", pose: d as PoseLandmarker });
      })
      .catch((e) => {
        console.warn("[capture] tracker unavailable:", e);
        if (!cancelled) setDetector({ state: "failed" });
      });
    return () => {
      cancelled = true;
      made?.close();
    };
  }, [kind]);

  const commit = useCallback((t: Tracker) => {
    trackerRef.current = t;
    setTracker(t);
  }, []);

  // Grab the current video frame (cropped) as a JPEG.
  const grab = useCallback(
    (box: Box | null): Promise<Blob | null> => {
      const v = video.current;
      if (!v || !v.videoWidth) return Promise.resolve(null);
      const { sx, sy, sw, sh } = cropFor(kind, box, v.videoWidth, v.videoHeight);
      const c = document.createElement("canvas");
      c.width = Math.round(sw);
      c.height = Math.round(sh);
      c.getContext("2d")!.drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
      return new Promise((res) => c.toBlob((b) => res(b), "image/jpeg", 0.92));
    },
    [kind],
  );

  // The measuring loop.
  useEffect(() => {
    if (!live || detector.state !== "ready" || manual || !armed) return;
    const v = video.current!;
    const probe = document.createElement("canvas");
    const pctx = probe.getContext("2d", { willReadFrequently: true })!;
    let raf = 0;
    let last = 0;
    let lastT = 0;

    const quality = (box: Box | null) => {
      const vw = v.videoWidth;
      const vh = v.videoHeight;
      const b = box ?? { x: 0.25, y: 0.1, w: 0.5, h: 0.8 };
      const sx = Math.max(0, b.x * vw);
      const sy = Math.max(0, b.y * vh);
      const sw = Math.max(8, Math.min(vw - sx, b.w * vw));
      const sh = Math.max(8, Math.min(vh - sy, b.h * vh));
      probe.width = 160;
      probe.height = Math.max(8, Math.round((160 * sh) / sw));
      pctx.drawImage(v, sx, sy, sw, sh, 0, 0, probe.width, probe.height);
      return frameQuality(pctx.getImageData(0, 0, probe.width, probe.height).data, probe.width, probe.height);
    };

    /** The face circle, in video pixels (the preview is object-cover and maybe mirrored). */
    const circleInVideo = () => {
      const st = stage.current?.getBoundingClientRect();
      const ci = circle.current?.getBoundingClientRect();
      if (!st || !ci) return { cx: v.videoWidth / 2, cy: v.videoHeight / 2, r: Math.min(v.videoWidth, v.videoHeight) / 3 };
      const scale = Math.max(st.width / v.videoWidth, st.height / v.videoHeight);
      const ox = (st.width - v.videoWidth * scale) / 2;
      const oy = (st.height - v.videoHeight * scale) / 2;
      let cx = (ci.left - st.left + ci.width / 2 - ox) / scale;
      if (mirrored) cx = v.videoWidth - cx;
      return { cx, cy: (ci.top - st.top + ci.height / 2 - oy) / scale, r: ci.width / 2 / scale };
    };

    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (t - last < ANALYSE_EVERY_MS || v.readyState < 2 || !v.videoWidth) return;
      last = t;
      let yaw: number | null = null;
      let pitch: number | null = null;
      let box: Box | null = null;
      let framed = false;
      let framingText: string | undefined;
      try {
        if (detector.face) {
          const r = detector.face.detectForVideo(v, t);
          const lm = r.faceLandmarks?.[0] as Point[] | undefined;
          if (lm?.length) {
            const pose = headPose(lm, r.facialTransformationMatrixes?.[0]?.data);
            box = faceBox(lm);
            if (pose && box) {
              yaw = pose.yaw;
              pitch = pose.pitch;
              const c = circleInVideo();
              const px = { x: box.x * v.videoWidth, y: box.y * v.videoHeight, w: box.w * v.videoWidth, h: box.h * v.videoHeight };
              const fit = faceFit(px, c);
              framed = fit === "ok";
              if (fit !== "ok") framingText = FACE_FIT_TEXT[fit];
            }
          }
        } else if (detector.pose) {
          const r = detector.pose.detectForVideo(v, t);
          const img = r.landmarks?.[0] as Point[] | undefined;
          const world = r.worldLandmarks?.[0] as Point[] | undefined;
          if (img?.length && world?.length) {
            const fit = bodyFit(img);
            yaw = bodyYaw(world, img);
            box = bodyBox(img);
            framed = fit === "ok";
            if (fit !== "ok") framingText = BODY_FIT_TEXT[fit];
          }
        }
      } catch (e) {
        console.warn("[capture] frame skipped:", e);
        return;
      }
      if (yaw === null) {
        lastYaw.current = null;
        setNow({ yaw: null, pitch: null, problem: "framing", framingText });
        return;
      }
      lastBox.current = box;
      const q = quality(box);
      const speed = turnSpeed(kind, lastYaw.current, yaw, t - lastT);
      lastYaw.current = yaw;
      lastT = t;
      const frameId = nextFrameId(kind);
      const before = trackerRef.current;
      const res = offer(before, { frameId, yaw, pitch, sharpness: q.sharpness, brightness: q.brightness, speed, framed });
      setNow({ yaw, pitch, problem: res.problem, framingText });
      if (res.tracker !== before) commit(res.tracker);
      if (res.keep) {
        void grab(box).then((b) => {
          if (!b) return;
          frames.set(frameId, b);
          // Drop frames no sector points to any more.
          const keep = liveFrameIds(trackerRef.current);
          for (const id of frames.keys()) if (id.startsWith(`${kind}-`) && !keep.has(id)) frames.delete(id);
        });
      }
      if (res.justFilled && res.target !== null) {
        if ("vibrate" in navigator) navigator.vibrate?.(12);
        const t2 = res.tracker;
        setAnnounce(`${targetLabel(kind, res.target)} captured. ${filledCount(t2)} of ${t2.sectors.length}.`);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [live, detector, manual, armed, kind, mirrored, grab, frames, commit]);

  // Finish: the retaken sector is back, or every sector is filled.
  useEffect(() => {
    if (finished.current) return;
    const done = focus !== null ? tracker.sectors.find((s) => s.target === focus)?.filled : allDone(tracker);
    if (!done) return;
    finished.current = true;
    const id = setTimeout(() => onDone(trackerRef.current), 700);
    return () => clearTimeout(id);
  }, [tracker, focus, onDone]);

  // Body: a countdown before tracking starts, so there's time to walk back to the mark.
  useEffect(() => {
    if (countdown === null) return;
    if (countdown === 0) {
      /* eslint-disable-next-line react-hooks/set-state-in-effect -- the countdown hands over to tracking */
      setCountdown(null);
      setArmed(true);
      return;
    }
    const id = setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => clearTimeout(id);
  }, [countdown]);

  const [manualTimer, setManualTimer] = useState<number | null>(null);
  const takeManual = useCallback(
    async (target: number) => {
      const blob = await grab(kind === "face" ? lastBox.current : null);
      if (!blob) return;
      const frameId = nextFrameId(kind);
      frames.set(frameId, blob);
      const measured = lastYaw.current;
      const t = setManual(trackerRef.current, target, frameId, measured !== null && Math.abs(measured - target) < 25 ? measured : null);
      commit(t);
      if ("vibrate" in navigator) navigator.vibrate?.(12);
      setAnnounce(`${targetLabel(kind, target)} taken.`);
      const nextEmpty = t.sectors.find((s) => !s.filled);
      if (nextEmpty && focus === null) setPickedTarget(nextEmpty.target);
    },
    [grab, kind, frames, commit, focus],
  );
  useEffect(() => {
    if (manualTimer === null) return;
    if (manualTimer === 0) {
      /* eslint-disable-next-line react-hooks/set-state-in-effect -- the timer fires the shutter */
      setManualTimer(null);
      void takeManual(pickedTarget);
      return;
    }
    const id = setTimeout(() => setManualTimer((c) => (c === null ? null : c - 1)), 1000);
    return () => clearTimeout(id);
  }, [manualTimer, takeManual, pickedTarget]);

  const chips = useRef<HTMLDivElement>(null);
  useEffect(() => {
    chips.current?.querySelector("[data-picked]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pickedTarget]);

  const guide = useMemo(() => {
    if (!live) return null;
    if (manual || detector.state === "failed") return { text: kind === "face" ? "Pick an angle, turn your head to it, then take the photo." : "Pick an angle, turn to it, then take the photo.", tone: "fix" as const };
    if (detector.state === "loading") return { text: "Getting the tracker ready. It runs on this device.", tone: "fix" as const };
    if (!armed) return { text: "Prop the phone up at waist height, about 2.5 metres away, then press Start.", tone: "fix" as const };
    return guidance(tracker, now, now.pitch);
  }, [live, manual, detector.state, armed, tracker, now, kind]);

  const done = filledCount(tracker);
  const total = tracker.sectors.length;
  const canFinish = kind === "face" ? requiredDone(tracker) : done > 0;
  const big = kind === "body";

  // ---------- states without a picture ----------
  if (status.kind === "denied" || status.kind === "none" || status.kind === "insecure" || status.kind === "error") {
    const copy =
      status.kind === "denied"
        ? { title: "Camera access is off", body: "Allow the camera for this site in your browser settings, then try again. Nothing is recorded or uploaded while you capture." }
        : status.kind === "none"
          ? { title: "No camera found", body: "This device has no camera Atelier can use. You can still add photos of you on the Me screen." }
          : status.kind === "insecure"
            ? { title: "The camera needs a secure connection", body: "Browsers only open the camera on https or on this computer. Open Atelier through its https address and try again." }
            : { title: "The camera didn't start", body: status.message };
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-canvas px-6 text-center" data-testid="capture-camera-problem">
        <h1 className="display max-w-sm text-heading text-ink">{copy.title}</h1>
        <p className="max-w-sm text-ink-2">{copy.body}</p>
        <div className="flex flex-wrap justify-center gap-3">
          {status.kind !== "none" && <Button onClick={retry}>Try again</Button>}
          <Button variant="secondary" onClick={onBack}>
            Back
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div ref={stage} className="fixed inset-0 z-[80] overflow-hidden bg-canvas text-ink" data-theme="dark" data-testid={`capture-step-${kind}`}>
      <video
        ref={video}
        className={cn("absolute inset-0 size-full object-cover", mirrored && "-scale-x-100", !live && "opacity-0")}
        playsInline
        muted
        aria-label={kind === "face" ? "Camera preview of your face" : "Camera preview"}
      />

      {kind === "face" ? (
        <div className="absolute inset-0 grid place-items-center">
          <div
            ref={circle}
            className="relative aspect-square w-[min(74vw,46dvh,360px)] rounded-full shadow-[0_0_0_200vmax_rgb(12_13_15/0.84)]"
            data-testid="capture-circle"
          >
            <FaceRing tracker={tracker} yaw={now.yaw} className="absolute -inset-[11%] size-[122%]" />
          </div>
        </div>
      ) : (
        <>
          <BodyFrameGuide />
          <div className="absolute inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+132px)] flex justify-center">
            <BodyDial tracker={tracker} yaw={now.yaw} className="size-[min(38vw,160px)] drop-shadow-[0_2px_6px_rgb(0_0_0/0.6)]" />
          </div>
        </>
      )}

      {/* The camera frame: HUD crop corners between the top bar and the bottom controls. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-3 top-[calc(env(safe-area-inset-top)+64px)] bottom-[calc(env(safe-area-inset-bottom)+12px)] md:inset-x-6">
        <CropCorners inset={0} size={20} className="[&>span]:border-ink-2" />
      </div>

      {/* Top bar: back, progress, camera switch */}
      <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-3 px-4 pt-[calc(env(safe-area-inset-top)+12px)]">
        <button
          type="button"
          onClick={onBack}
          className="min-h-11 rounded-control bg-black/50 px-4 text-small text-ink backdrop-blur-md transition-transform active:scale-95 motion-reduce:transition-none"
        >
          Back
        </button>
        <p className="mono rounded-pin bg-black/50 px-2.5 py-1.5 text-[13px] text-ink backdrop-blur-md" data-testid="capture-progress">
          {kind === "face" ? "Face" : "Body turn"}, {done} of {total}
        </p>
        {kind === "body" ? (
          <button
            type="button"
            onClick={() => setFacing((f) => (f === "user" ? "environment" : "user"))}
            className="min-h-11 rounded-control bg-black/50 px-4 text-small text-ink backdrop-blur-md transition-transform active:scale-95 motion-reduce:transition-none"
          >
            {facing === "user" ? "Rear camera" : "Front camera"}
          </button>
        ) : (
          <span className="w-[72px]" aria-hidden />
        )}
      </div>

      {/* Guidance */}
      <div className={cn("absolute inset-x-0 px-6 text-center", kind === "face" ? "top-[calc(env(safe-area-inset-top)+76px)]" : "top-[calc(env(safe-area-inset-top)+84px)]")}>
        {!live ? (
          <p role="status" className="inline-flex items-center gap-2 text-ink-2">
            <Spinner size={14} /> Starting the camera.
          </p>
        ) : (
          guide && (
            <p
              data-testid="capture-guidance"
              className={cn(
                "mx-auto max-w-md font-medium text-balance drop-shadow-[0_1px_3px_rgb(0_0_0/0.8)]",
                big ? "text-[1.75rem] leading-tight md:text-[2.25rem]" : "text-[1.25rem] leading-snug",
                guide.tone === "done" ? "text-ok" : "text-ink",
              )}
            >
              {guide.text}
            </p>
          )
        )}
        {countdown !== null && (
          <p className="mono mt-6 text-[5rem] leading-none text-ink" aria-live="assertive" data-testid="capture-countdown">
            {countdown}
          </p>
        )}
        {manualTimer !== null && (
          <p className="mono mt-6 text-[5rem] leading-none text-ink" aria-live="assertive">
            {manualTimer}
          </p>
        )}
      </div>
      <p className="sr-only" aria-live="polite" data-testid="capture-announce">
        {announce}
      </p>

      {/* Bottom controls */}
      <div className="absolute inset-x-0 bottom-0 px-4 pb-[calc(env(safe-area-inset-bottom)+16px)]">
        {manual || detector.state === "failed" ? (
          <div className="mx-auto max-w-xl space-y-3 rounded-panel bg-black/60 p-3 backdrop-blur-md" data-testid="capture-manual">
            <div className="flex min-h-11 items-center justify-between gap-3 px-1">
              <p className="text-small text-ink-2">
                {detector.state === "failed" ? "Automatic tracking isn't available here, so take each angle yourself." : "Taking photos by hand."}
              </p>
              {detector.state === "ready" && (
                <button type="button" onClick={() => setManualMode(false)} className="min-h-11 shrink-0 rounded-control px-2 text-small text-ink underline underline-offset-4">
                  Use tracking
                </button>
              )}
            </div>
            <div ref={chips} role="radiogroup" aria-label="Angle to take" className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
              {tracker.sectors.map((s) => (
                <button
                  key={s.target}
                  type="button"
                  role="radio"
                  aria-checked={pickedTarget === s.target}
                  onClick={(e) => {
                    setPickedTarget(s.target);
                    e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
                  }}
                  data-picked={pickedTarget === s.target || undefined}
                  className={cn(
                    "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-control border px-3.5 text-small transition-colors",
                    pickedTarget === s.target ? "border-ink bg-inverse text-on-inverse" : "border-control text-ink",
                  )}
                >
                  {s.filled && <CheckGlyph />}
                  {targetLabel(kind, s.target)}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <Button
                onClick={() => (kind === "body" ? setManualTimer(BODY_COUNTDOWN) : void takeManual(pickedTarget))}
                disabled={!live || manualTimer !== null}
                className="flex-1"
                data-testid="capture-take-now"
              >
                {kind === "body" ? "Take photo in 5 seconds" : "Take photo now"}
              </Button>
              {done > 0 && (
                <Button variant="secondary" onClick={() => onDone(trackerRef.current)} data-testid="capture-review">
                  Review
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="mx-auto flex max-w-xl flex-wrap items-center justify-center gap-2">
            {kind === "body" && !armed && countdown === null && (
              <Button onClick={() => setCountdown(BODY_COUNTDOWN)} disabled={!live || detector.state !== "ready"} data-testid="capture-start">
                Start in 5 seconds
              </Button>
            )}
            <Button variant="secondary" onClick={() => setManualMode(true)} className="bg-black/50 backdrop-blur-md" data-testid="capture-manual-toggle">
              Take photos manually
            </Button>
            {canFinish && (
              <Button variant="secondary" onClick={() => onDone(trackerRef.current)} className="bg-black/50 backdrop-blur-md" data-testid="capture-review">
                {kind === "face" && !allDone(tracker) ? "Skip full turns" : "Review"}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function CheckGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label="captured">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

/** Head-to-feet framing marks for the body turn: where the head and feet should sit. */
function BodyFrameGuide() {
  return (
    <svg viewBox="0 0 60 100" preserveAspectRatio="xMidYMid meet" className="pointer-events-none absolute inset-x-0 top-[calc(env(safe-area-inset-top)+30%)] h-[44%] w-full text-ink opacity-50" aria-hidden>
      <g fill="none" stroke="currentColor" strokeWidth="0.6" vectorEffect="non-scaling-stroke">
        <path d="M18 4h24M18 96h24" />
        <g strokeDasharray="2 1.6">
          <ellipse cx="30" cy="11" rx="4.6" ry="5.6" />
          <path d="M30 17c-7 0-10.5 2-11.2 7l-2.8 26h4.2l2.8-20 .7 22-1.4 42h5.6l2.1-34 2.1 34h5.6l-1.4-42 .7-22 2.8 20h4.2l-2.8-26c-.7-5-4.2-7-11.2-7z" />
        </g>
      </g>
    </svg>
  );
}
