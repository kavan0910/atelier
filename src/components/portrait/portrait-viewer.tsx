"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ClientProfile } from "@/components/me/types";
import { Button } from "@/components/ui/button";
import type { Angle } from "@/lib/portrait/angles";
import {
  PortraitClientError,
  emptyFrames,
  fetchPortraitStatus,
  preloadFrames,
  requestPortrait,
  type Frames,
  type PortraitErrorCode,
  type PortraitStatusDTO,
  type PortraitUsage,
} from "./api";
import { BestShape } from "./best-shape";
import { EditAvatar } from "./edit-avatar";
import { HairStyles } from "./hair-styles";
import { registerRenderCache } from "./render-cache";
import { PortraitStage, type PortraitContent } from "./portrait-stage";

/**
 * Best quality: after the front exists, its two neighbours are rendered ahead of time. Economy renders nothing
 * ahead (the server's plan says which): every other angle waits until you turn to it.
 */
const PREFETCH: Angle[] = ["three-quarter-left", "three-quarter-right"];
/** Zoomed this far (or as far as the frame allows) on a 1K frame, Economy asks for a 2K copy of that one angle. */
const SHARPEN_AT = 1.9;
const BUSY_RETRY_MS = 3000;
const BUSY_RETRIES = 20;

export type PortraitViewerProps = {
  /** The look's pieces, or null for the base portrait (plain neutral clothes). */
  itemIds: string[] | null;
  /** Names what you're wearing: "Look 1, Safe". The caption adds "Drag to turn." */
  caption?: string;
  archClassName?: string;
  ratio?: string | null;
  className?: string;
  /** Render the front automatically when it's missing (default true). */
  autoRender?: boolean;
  /** Wait this long after the look changes before auto-rendering (fast tab switching shouldn't render each look). */
  settleMs?: number;
  /** Show a Regenerate button (Me). */
  regenerate?: boolean;
  /** Changes when your photos change, so the viewer re-checks what exists. */
  photosKey?: string;
  /** Without a photo: "Add photos on Me" (default), "Add a photo" jumping to the uploader on this page (Me), or nothing. */
  addPhotos?: "link" | "here" | "none";
  /** Extra actions under the mirror. */
  actions?: ReactNode;
  onUsage?: (u: PortraitUsage) => void;
  /** The front render for this look whenever it changes (null while there is none). */
  onFront?: (url: string | null) => void;
  /** Show "Edit avatar" (replace the body photos and rebuild) once there is a photo. Default true. */
  editable?: boolean;
  /** Show "Your best shape" (add your own photos, tap your picture, see you at your best realistic shape). Default false. */
  bestShape?: boolean;
  /** Show "Try hairstyles" (zoom in on your face and hair, see popular styles on you). Default false. */
  hairStyles?: boolean;
  /** The body photos changed through "Edit avatar" (Me passes this to refresh its uploader). */
  onPhotosChanged?: (profile: ClientProfile | null) => void;
};

type Job = { angle: Angle; regenerate: boolean; tries: number; /** "2K": the sharper re-make for zooming. */ size?: "2K" };
type Failure = { code: PortraitErrorCode; message: string; angle: Angle };

const lookKey = (ids: string[] | null) => (ids?.length ? [...new Set(ids)].sort().join(",") : "base");

/**
 * "Photo-real you" in the mirror. Gemini renders you, from your own photos, wearing the look, from six angles; you
 * drag to turn between them. The front renders first (curtain drawn while it does, then pulled aside); its two
 * neighbours render next; any other angle renders when you turn to it. Missing angles show the nearest one dimmed
 * with a "Turning" plaque. Without a photo: a line-drawn stand-in. Without a Gemini key: your own photo.
 * Place inside the screen's Spotlight.
 */
export function PortraitViewer({
  itemIds,
  caption,
  archClassName,
  ratio = "3/4",
  className,
  autoRender = true,
  settleMs = 0,
  regenerate: showRegenerate = false,
  photosKey = "",
  addPhotos = "link",
  actions,
  onUsage,
  onFront,
  editable = true,
  bestShape = false,
  hairStyles = false,
  onPhotosChanged,
}: PortraitViewerProps) {
  const look = lookKey(itemIds);
  // Bumped after an avatar edit so the viewer re-checks what exists for the new photos.
  const [edits, setEdits] = useState(0);
  const [editing, setEditing] = useState(false);
  const [best, setBest] = useState(false);
  const [hair, setHair] = useState(false);
  const key = `${look}|${photosKey}|${edits}`;
  const ids = useMemo(() => (look === "base" ? null : look.split(",")), [look]);

  const [status, setStatus] = useState<PortraitStatusDTO | null>(null);
  const [frames, setFrames] = useState<Frames>(emptyFrames);
  // 2K re-makes made on zoom (Economy); shown in place of the 1K frame once decoded.
  const [sharp, setSharp] = useState<Frames>(emptyFrames);
  const [framesKey, setFramesKey] = useState<string | null>(null);
  const [queue, setQueue] = useState<Job[]>([]);
  const [running, setRunning] = useState<Job | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const gen = useRef(0);
  const abort = useRef<AbortController | null>(null);
  // Read from async callbacks; kept in sync after each render.
  const framesRef = useRef(frames);
  const sharpRef = useRef(sharp);
  const onUsageRef = useRef(onUsage);
  useEffect(() => {
    framesRef.current = frames;
    sharpRef.current = sharp;
    onUsageRef.current = onUsage;
  });

  const enqueue = useCallback((angles: Angle[], opts: { regenerate?: boolean; front?: boolean; size?: "2K" } = {}) => {
    setQueue((q) => {
      const next = [...q];
      for (const angle of angles) {
        const have = opts.size ? sharpRef.current[angle] : framesRef.current[angle];
        if (!opts.regenerate && (have || next.some((j) => j.angle === angle && j.size === opts.size))) continue;
        const job: Job = { angle, regenerate: Boolean(opts.regenerate), tries: 0, ...(opts.size ? { size: opts.size } : {}) };
        if (opts.front) next.unshift(job);
        else next.push(job);
      }
      return next;
    });
  }, []);

  // Keep rendered frames on this device (service worker, cache-first) so turning a seen look is instant.
  useEffect(() => registerRenderCache(), []);

  // Load what exists for this look (and these photos). Keeps the previous look's frames on screen meanwhile.
  useEffect(() => {
    const g = ++gen.current;
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    /* eslint-disable react-hooks/set-state-in-effect -- a new look resets the render queue */
    setQueue([]);
    setRunning(null);
    setWaiting(false);
    setFailure(null);
    setLoadError(null);
    /* eslint-enable react-hooks/set-state-in-effect */
    let timer = 0;
    fetchPortraitStatus(ids, ctrl.signal)
      .then((s) => {
        if (g !== gen.current) return;
        setStatus(s);
        setFrames(s.angles);
        framesRef.current = s.angles;
        const sh = s.sharp ?? emptyFrames();
        setSharp(sh);
        sharpRef.current = sh;
        setFramesKey(key);
        onUsageRef.current?.(s.usage);
        // Warm every frame this look already has (and the service worker keeps them), so turning is instant.
        void preloadFrames(Object.values(s.angles));
        // New renders are opt-in (they cost money): with them off, only the frames already made are shown.
        if (!s.hasPhoto || !s.provider || !s.rendering) return;
        if (s.angles.front) {
          if (s.plan?.prefetch) enqueue(PREFETCH);
        }
        else if (autoRender) timer = window.setTimeout(() => g === gen.current && enqueue(["front"], { front: true }), settleMs);
      })
      .catch((e) => {
        if (g !== gen.current || ctrl.signal.aborted) return;
        setLoadError(e instanceof Error ? e.message : "The portrait couldn't be loaded.");
      });
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [key, ids, autoRender, settleMs, enqueue]);

  // The render worker: one job at a time (the server allows one render per user).
  useEffect(() => {
    if (running || !queue.length) return;
    const [job, ...rest] = queue;
    const g = gen.current;
    const ctrl = abort.current;
    /* eslint-disable react-hooks/set-state-in-effect -- pull the next job off the queue */
    setQueue(rest);
    setRunning(job);
    /* eslint-enable react-hooks/set-state-in-effect */
    requestPortrait(ids, job.angle, job.regenerate, ctrl?.signal, job.size)
      .then(async (r) => {
        if (g !== gen.current) return;
        onUsageRef.current?.(r.usage);
        setStatus((s) => (s ? { ...s, usage: r.usage } : s));
        setWaiting(false);
        if (job.size) {
          // Decode the sharper frame first, so the swap never shows a half-loaded image.
          await preloadFrames([r.imageUrl]);
          if (g !== gen.current) return;
          setSharp((f) => {
            const next = { ...f, [job.angle]: r.imageUrl };
            sharpRef.current = next;
            return next;
          });
          setRunning(null);
          return;
        }
        if (job.angle === "front" && job.regenerate) {
          setSharp(emptyFrames());
          sharpRef.current = emptyFrames();
        }
        setFrames((f) => {
          // A new front makes the other angles stale (they were turned from the old front).
          const base = job.angle === "front" && job.regenerate ? { ...emptyFrames(), front: r.imageUrl } : { ...f, [job.angle]: r.imageUrl };
          // A left render brings its mirrored right twin with it (Economy).
          const next = { ...base, ...Object.fromEntries(Object.entries(r.extra ?? {}).filter(([, u]) => u)) } as Frames;
          framesRef.current = next;
          return next;
        });
        if (job.angle === "front" && status?.plan?.prefetch) enqueue(PREFETCH);
        setRunning(null);
      })
      .catch((e) => {
        if (g !== gen.current || ctrl?.signal.aborted) return;
        const err = e instanceof PortraitClientError ? e : new PortraitClientError("Couldn't reach the portrait service.", "unknown");
        if (err.code === "busy" && job.tries < BUSY_RETRIES) {
          setWaiting(true);
          window.setTimeout(() => {
            if (g !== gen.current) return;
            setQueue((q) => [{ ...job, tries: job.tries + 1 }, ...q]);
            setRunning(null);
          }, BUSY_RETRY_MS);
          return;
        }
        setWaiting(false);
        if (job.size) {
          // A sharper frame is a nicety: if it can't be made, the 1K frame stays and nothing is shown.
          setRunning(null);
          return;
        }
        setFailure({ code: err.code, message: err.message, angle: job.angle });
        setQueue([]);
        setRunning(null);
      });
  }, [queue, running, ids, enqueue, status?.plan?.prefetch]);

  const frontUrl = framesKey === key ? frames.front : null;
  useEffect(() => {
    onFront?.(frontUrl);
  }, [frontUrl, onFront]);

  const onRest = useCallback(
    (angle: Angle) => {
      if (!status?.hasPhoto || !status.provider || !status.rendering || failure?.code === "cap") return;
      if (!framesRef.current[angle]) {
        setFailure(null);
        enqueue([angle], { front: true });
      }
    },
    [status, failure, enqueue],
  );

  const onZoom = useCallback(
    (angle: Angle, level: number, max: number) => {
      if (!status?.plan?.sharpenOnZoom || !status.provider || !status.rendering || failure?.code === "cap") return;
      if (!framesRef.current[angle] || sharpRef.current[angle]) return;
      if (level >= SHARPEN_AT || (level > 1.3 && level >= max - 0.05)) enqueue([angle], { front: true, size: "2K" });
    },
    [status, failure, enqueue],
  );

  const retry = () => {
    const angle = failure && frames.front ? failure.angle : "front";
    setFailure(null);
    enqueue([angle], { front: true });
  };

  // ── what stands in the mirror ──
  const fresh = framesKey === key; // frames on screen belong to this look
  const jobs = [...(running ? [running] : []), ...queue];
  const pending = jobs.filter((j) => !j.size).map((j) => j.angle);
  const sharpening = jobs.filter((j) => j.size).map((j) => j.angle);
  // The sharper frame wins wherever there is one.
  const shown = useMemo(() => Object.fromEntries(Object.entries(frames).map(([a, u]) => [a, sharp[a as Angle] ?? u])) as Frames, [frames, sharp]);
  const hasFront = Boolean(frames.front);
  // The front is on its way: queued, rendering, or about to be auto-rendered for this look.
  const autoFront = autoRender && fresh && !hasFront && Boolean(status?.hasPhoto && status.provider && status.rendering);
  const renderingFront = !failure && ((pending.includes("front") && (!hasFront || running?.regenerate === true)) || autoFront);

  const kind: PortraitContent["kind"] = !status
    ? "blank"
    : !status.hasPhoto
      ? "figure"
      : !status.provider || (!hasFront && !renderingFront)
        ? status.photoUrl
          ? "photo"
          : "figure"
        : "turntable";
  const content: PortraitContent =
    kind === "turntable"
      ? { kind, frames: shown, pending, onRest, onZoom, sharpening, resetKey: look, label: caption ? `You, ${caption.toLowerCase()}` : "You" }
      : kind === "photo"
        ? { kind, src: status!.photoUrl!, alt: "Your front photo" }
        : { kind };

  const curtainClosed = (!status && !loadError) || renderingFront;

  let statusText: ReactNode = null;
  if (waiting) statusText = "Waiting for another render to finish.";
  else if (renderingFront) statusText = `${ids ? "Dressing you in this look" : "Rendering your portrait"}. Usually 10 to 40 seconds.`;

  let note: ReactNode = null;
  if (status && !status.hasPhoto) note = "Add a full-length front photo to see yourself here.";
  else if (status && !status.provider) note = "This is your photo. A Gemini key turns it into a portrait you can turn around.";
  else if (status && !status.rendering)
    note = hasFront ? "New portrait renders are off, so only the angles already made can turn. Turn them on in Me > AI." : "New portrait renders are off, so this is your photo. Turn them on in Me > AI.";
  else if (failure?.code === "cap")
    note = hasFront ? `Today's ${status?.usage.limit ?? ""} renders are used, so only the angles already made can turn. More tomorrow.` : `Today's ${status?.usage.limit ?? ""} renders are used. The portrait renders again tomorrow.`;

  const error =
    loadError != null
      ? { message: loadError }
      : failure && failure.code !== "cap"
        ? { message: failure.message, onRetry: failure.code === "no-photo" || failure.code === "no-provider" || failure.code === "off" ? undefined : retry }
        : null;

  const turnable = kind === "turntable" && hasFront && fresh;
  const captionText = turnable ? `${caption ? `${caption}. ` : ""}Drag to turn.` : caption && kind !== "figure" ? `${caption}.` : null;

  const canEdit = editable && Boolean(status?.hasPhoto);
  // Best shape has its own photos, so it does not wait for the avatar's.
  const canBest = bestShape;
  const canHair = hairStyles;
  const footer = (
    <>
      {status && !status.hasPhoto && addPhotos !== "none" && (
        <Button href={addPhotos === "here" ? "#photos-h" : "/me#photos-h"} variant="secondary" size="sm">
          {addPhotos === "here" ? "Add a photo" : "Add photos on Me"}
        </Button>
      )}
      {showRegenerate && status?.hasPhoto && status.provider && status.rendering && (
        <Button
          variant="ghost"
          size="sm"
          disabled={!hasFront || Boolean(running) || status.usage.remaining === 0}
          onClick={() => {
            setFailure(null);
            enqueue(["front"], { regenerate: true, front: true });
          }}
        >
          Regenerate
        </Button>
      )}
      {canBest && (
        <Button variant="secondary" size="sm" onClick={() => setBest(true)} data-testid="best-shape-open">
          Your best shape
        </Button>
      )}
      {canHair && (
        <Button variant="secondary" size="sm" onClick={() => setHair(true)} data-testid="hair-styles-open">
          Try hairstyles
        </Button>
      )}
      {canEdit && (
        <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
          Edit avatar
        </Button>
      )}
      {actions}
    </>
  );
  const hasFooter = (status && !status.hasPhoto && addPhotos !== "none") || (showRegenerate && status?.hasPhoto && status.provider && status.rendering) || canEdit || canBest || canHair || actions;

  return (
    <>
      <PortraitStage
        className={className}
        archClassName={archClassName}
        ratio={ratio}
        content={content}
        curtainClosed={curtainClosed}
        caption={captionText}
        status={statusText}
        error={error}
        note={note}
        actions={hasFooter ? footer : null}
        fittingTitle={caption}
        fittingActions={
          canEdit || canBest || canHair
            ? (close) => (
                <>
                  {canHair && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        close();
                        setHair(true);
                      }}
                    >
                      Try hairstyles
                    </Button>
                  )}
                  {canBest && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        close();
                        setBest(true);
                      }}
                    >
                      Your best shape
                    </Button>
                  )}
                  {canEdit && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        close();
                        setEditing(true);
                      }}
                    >
                      Edit avatar
                    </Button>
                  )}
                </>
              )
            : undefined
        }
      />
      {canBest && <BestShape open={best} onClose={() => setBest(false)} onUsage={onUsage} />}
      {canHair && <HairStyles open={hair} onClose={() => setHair(false)} onUsage={onUsage} />}
      {canEdit && (
        <EditAvatar
          open={editing}
          onClose={() => setEditing(false)}
          onChanged={(p) => {
            setEdits((n) => n + 1);
            onPhotosChanged?.(p);
          }}
        />
      )}
    </>
  );
}
