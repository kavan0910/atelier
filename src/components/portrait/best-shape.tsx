"use client";
/* eslint-disable @next/next/no-img-element -- private, auth-gated photos and renders */
import { useCallback, useEffect, useRef, useState } from "react";
import { CameraIcon } from "@/components/room/icons";
import { CompareSlider } from "@/components/tryon/compare-slider";
import { CropCorners } from "@/components/studio/hud";
import { Button, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Sheet } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { IMAGE_ACCEPT, isImageFile, toBrowserReadable } from "@/lib/heic-client";
import { BEST_PHOTO_KINDS, BEST_PHOTO_LABEL, BEST_SHAPE_NOTE, BEST_SHAPE_PRIVACY } from "@/lib/portrait/best-shape-copy";
import {
  PortraitClientError,
  deleteBestPhoto,
  fetchBestShapeStatus,
  preloadFrames,
  requestBestShape,
  uploadBestPhoto,
  type BestPhotoKind,
  type BestPhotosDTO,
  type BestShapeStatusDTO,
} from "./api";

const BUSY_RETRY_MS = 3000;
const BUSY_RETRIES = 20;

type Phase =
  | { kind: "loading" }
  /** Add or change your photos (the front is required). */
  | { kind: "photos"; status: BestShapeStatusDTO }
  /** Photos are in and nothing is made yet: your picture stands there as the button. */
  | { kind: "ready"; status: BestShapeStatusDTO }
  | { kind: "making"; frontUrl: string | null; ratio: string; waiting: boolean }
  | { kind: "done"; frontUrl: string; bestUrl: string; ratio: string }
  | { kind: "error"; message: string; code: string; frontUrl: string | null; ratio: string };

export type BestShapeProps = { open: boolean; onClose: () => void; onUsage?: (u: BestShapeStatusDTO["usage"]) => void };

const asRatio = (r: string) => r.replace(":", "/");

/**
 * "Your best shape": you add your own full-length front photo (and, for a more accurate result, left, right and back
 * photos), then tap your picture and the app shows you after a year of steady training and good food, as a
 * Now / Best shape wipe over the same photo. It edits your photo and changes only the build. One image call, cached;
 * "Make another" asks for a new take. Always labelled as an AI illustration. Without a Gemini key, or with new
 * renders off, the sheet says so and still lets you manage your photos.
 */
export function BestShape({ open, onClose, onUsage }: BestShapeProps) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const run = useRef(0);
  const ctrl = useRef<AbortController | null>(null);
  const onUsageRef = useRef(onUsage);
  useEffect(() => {
    onUsageRef.current = onUsage;
  });

  const settle = useCallback(async (s: BestShapeStatusDTO) => {
    onUsageRef.current?.(s.usage);
    if (!s.hasPhoto) return setPhase({ kind: "photos", status: s });
    if (s.photos.front && s.bestUrl) {
      await preloadFrames([s.photos.front, s.bestUrl]);
      return setPhase({ kind: "done", frontUrl: s.photos.front, bestUrl: s.bestUrl, ratio: s.ratio });
    }
    setPhase({ kind: "ready", status: s });
  }, []);

  // Each open: your photos and what exists now.
  useEffect(() => {
    if (!open) return;
    const id = ++run.current;
    const c = new AbortController();
    ctrl.current?.abort();
    ctrl.current = c;
    /* eslint-disable react-hooks/set-state-in-effect -- opening resets the sheet */
    setPhase({ kind: "loading" });
    /* eslint-enable react-hooks/set-state-in-effect */
    fetchBestShapeStatus(c.signal)
      .then(async (s) => {
        if (id === run.current) await settle(s);
      })
      .catch((e) => {
        if (id !== run.current || c.signal.aborted) return;
        setPhase({ kind: "error", message: e instanceof Error ? e.message : "Couldn't load this. Try again.", code: "unknown", frontUrl: null, ratio: "3:4" });
      });
    return () => c.abort();
  }, [open, settle]);

  const make = useCallback(async (frontUrl: string | null, ratio: string, regenerate: boolean) => {
    const id = ++run.current;
    const c = new AbortController();
    ctrl.current?.abort();
    ctrl.current = c;
    for (let tries = 0; ; tries++) {
      setPhase({ kind: "making", frontUrl, ratio, waiting: tries > 0 });
      try {
        const r = await requestBestShape(regenerate, c.signal);
        if (id !== run.current) return;
        onUsageRef.current?.(r.usage);
        // Decode both frames first, so the wipe never opens on a half-loaded image.
        await preloadFrames([r.frontUrl, r.bestUrl]);
        if (id !== run.current) return;
        setPhase({ kind: "done", frontUrl: r.frontUrl, bestUrl: r.bestUrl, ratio: r.ratio });
        return;
      } catch (e) {
        if (id !== run.current || c.signal.aborted) return;
        const err = e instanceof PortraitClientError ? e : new PortraitClientError("Couldn't reach the server. Try again.", "unknown");
        if (err.code === "busy" && tries < BUSY_RETRIES) {
          await new Promise((r) => setTimeout(r, BUSY_RETRY_MS));
          if (id !== run.current) return;
          continue;
        }
        setPhase({ kind: "error", message: err.message, code: err.code, frontUrl, ratio });
        return;
      }
    }
  }, []);

  /** Back to the photos step with fresh numbers from the server. */
  const editPhotos = useCallback(async () => {
    const id = ++run.current;
    ctrl.current?.abort();
    try {
      const s = await fetchBestShapeStatus();
      if (id === run.current) setPhase({ kind: "photos", status: s });
    } catch (e) {
      if (id === run.current) setPhase({ kind: "error", message: e instanceof Error ? e.message : "Couldn't load your photos.", code: "unknown", frontUrl: null, ratio: "3:4" });
    }
  }, []);

  const close = () => {
    run.current++; // an answer that arrives after closing is ignored
    ctrl.current?.abort();
    onClose();
  };

  let body: React.ReactNode;
  switch (phase.kind) {
    case "loading":
      body = (
        <Frame ratio="3/4">
          <div className="absolute inset-0 grid place-items-center" role="status">
            <Spinner size={20} />
          </div>
        </Frame>
      );
      break;
    case "photos":
      body = <PhotosStep status={phase.status} onDone={() => void fetchBestShapeStatus().then(settle)} />;
      break;
    case "ready": {
      const s = phase.status;
      const blocked = !s.provider ? "key" : !s.rendering ? "off" : null;
      body = (
        <>
          <button
            type="button"
            onClick={() => !blocked && void make(s.photos.front, s.ratio, false)}
            aria-disabled={blocked !== null}
            aria-label={blocked ? "Your front photo" : "Show me my best shape"}
            data-testid="best-shape-start"
            className={cn("group/pic block w-full rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink", blocked && "cursor-default")}
          >
            <Frame ratio={asRatio(s.ratio)}>
              {s.photos.front && <img src={s.photos.front} alt="Your front photo" className="absolute inset-0 size-full object-cover" draggable={false} />}
              {!blocked && (
                <span className="absolute inset-x-0 bottom-0 z-[5] flex justify-center bg-gradient-to-t from-black/55 to-transparent px-4 pt-16 pb-5">
                  <span className="rounded-control bg-primary px-5 py-3 text-[15px] font-medium text-on-primary transition-transform duration-[var(--dur-quick)] group-active/pic:scale-[0.97]">
                    Tap to see your best shape
                  </span>
                </span>
              )}
            </Frame>
          </button>
          <p className="mt-4 text-small text-ink-2">
            {blocked === "key"
              ? "This needs a Gemini key. Add one in Me > AI."
              : blocked === "off"
                ? "New renders are off. Turn on “Make new portraits and try-ons” in Me > AI to see this."
                : "Same photo, same you. Only the build changes."}
          </p>
          <PhotoCount photos={s.photos} />
          <Button variant="ghost" size="sm" className="mt-2" onClick={() => void editPhotos()}>
            Change photos
          </Button>
        </>
      );
      break;
    }
    case "making":
      body = (
        <>
          <Frame ratio={asRatio(phase.ratio)}>
            {phase.frontUrl && <img src={phase.frontUrl} alt="" className="absolute inset-0 size-full object-cover opacity-60" draggable={false} />}
            <div className="absolute inset-0 z-[5] grid place-items-center">
              <Spinner size={22} />
            </div>
          </Frame>
          <p role="status" className="mt-4 flex items-center gap-2.5 text-small text-ink-2">
            {phase.waiting ? "Waiting for another render to finish." : "Working on your best shape. Usually 20 to 60 seconds."}
          </p>
        </>
      );
      break;
    case "done":
      body = (
        <>
          <Frame ratio={asRatio(phase.ratio)}>
            <div className="absolute inset-0" data-testid="best-shape-result">
              <CompareSlider
                beforeLabel="Now"
                afterLabel="Best shape"
                initial={50}
                before={<img src={phase.frontUrl} alt="You now (your photo)" className="size-full object-cover" draggable={false} />}
                after={<img src={phase.bestUrl} alt="You at your best shape (AI illustration)" className="size-full object-cover" draggable={false} />}
              />
            </div>
          </Frame>
          <p className="mt-4 text-small text-ink-3">{BEST_SHAPE_NOTE}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <a href={phase.bestUrl} download="best-shape" className={buttonClass({ variant: "secondary", size: "sm" })}>
              Save image
            </a>
            <Button variant="ghost" size="sm" onClick={() => void make(phase.frontUrl, phase.ratio, true)}>
              Make another
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void editPhotos()}>
              Change photos
            </Button>
          </div>
        </>
      );
      break;
    case "error":
      body = (
        <>
          <Frame ratio={asRatio(phase.ratio)}>{phase.frontUrl && <img src={phase.frontUrl} alt="Your front photo" className="absolute inset-0 size-full object-cover" draggable={false} />}</Frame>
          <div role="alert" className="mt-4 flex flex-wrap items-center gap-3">
            <p className="basis-full text-danger">{phase.message}</p>
            {phase.frontUrl && !["no-photo", "no-provider", "off", "cap"].includes(phase.code) && (
              <Button variant="secondary" size="sm" onClick={() => void make(phase.frontUrl, phase.ratio, false)}>
                Try again
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => void editPhotos()}>
              {phase.code === "no-photo" ? "Add photos" : "Change photos"}
            </Button>
          </div>
        </>
      );
      break;
  }

  return (
    <Sheet open={open} onClose={close} title="Your best shape" description="You after a year of steady training and good food, made from your own photos. An illustration, not a forecast.">
      <div data-testid="best-shape" className="mx-auto w-full max-w-[26rem]">
        {body}
      </div>
    </Sheet>
  );
}

function PhotoCount({ photos }: { photos: Record<BestPhotoKind, string | null> }) {
  const extra = BEST_PHOTO_KINDS.filter((k) => k !== "front" && photos[k]).length;
  return (
    <p className="mt-1 text-small text-ink-3">
      {extra === 3 ? "Using your front, left, right and back photos." : extra ? `Using your front photo and ${extra} more. All four give the most accurate result.` : "Using your front photo. Adding left, right and back photos makes it more accurate."}
    </p>
  );
}

/** Add, replace or remove the four photos. The front is required; "Continue" appears once it is in. */
function PhotosStep({ status, onDone }: { status: BestShapeStatusDTO; onDone: () => void }) {
  const [photos, setPhotos] = useState(status.photos);
  const [ratio, setRatio] = useState(status.ratio);
  const [busy, setBusy] = useState<BestPhotoKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const apply = (d: BestPhotosDTO) => {
    setPhotos(d.photos);
    setRatio(d.ratio);
  };
  const pick = async (kind: BestPhotoKind, file: File) => {
    setError(null);
    if (!isImageFile(file)) return setError("That file isn't an image. Choose a photo.");
    setBusy(kind);
    try {
      apply(await uploadBestPhoto(kind, await toBrowserReadable(file)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "That photo couldn't be saved. Try again.");
    } finally {
      setBusy(null);
    }
  };
  const remove = async (kind: BestPhotoKind) => {
    setError(null);
    setBusy(kind);
    try {
      apply(await deleteBestPhoto(kind));
    } catch (e) {
      setError(e instanceof Error ? e.message : "That photo couldn't be removed. Try again.");
    } finally {
      setBusy(null);
    }
  };
  return (
    <div data-testid="best-shape-photos">
      <p className="text-small text-ink-2">Use photos of you in the shape you are in now, in the clothes you want to keep (or none). Good light, the whole body in frame, standing straight.</p>
      <div className="mt-4 grid grid-cols-2 gap-3">
        {BEST_PHOTO_KINDS.map((k) => (
          <PhotoSlot key={k} kind={k} src={photos[k]} busy={busy === k} disabled={busy !== null} ratio={ratio} onPick={(f) => void pick(k, f)} onRemove={() => void remove(k)} />
        ))}
      </div>
      <p className="mt-4 text-small text-ink-3">{BEST_SHAPE_PRIVACY}</p>
      {error && (
        <p role="alert" className="mt-3 text-danger">
          {error}
        </p>
      )}
      <div className="mt-4">
        <Button onClick={onDone} disabled={!photos.front || busy !== null} data-testid="best-shape-continue">
          {photos.front ? "Continue" : "Add your front photo to continue"}
        </Button>
      </div>
    </div>
  );
}

function PhotoSlot({ kind, src, busy, disabled, ratio, onPick, onRemove }: { kind: BestPhotoKind; src: string | null; busy: boolean; disabled: boolean; ratio: string; onPick: (f: File) => void; onRemove: () => void }) {
  const file = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const { label, tip } = BEST_PHOTO_LABEL[kind];
  const onChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) onPick(f);
  };
  return (
    <div className="min-w-0">
      <div className="relative aspect-[3/4] overflow-hidden rounded-[4px] border border-line bg-surface" style={src && kind === "front" ? { aspectRatio: asRatio(ratio) } : undefined}>
        <button
          type="button"
          disabled={disabled}
          onClick={() => file.current?.click()}
          aria-label={src ? `Replace ${label.toLowerCase()} photo` : `Add ${label.toLowerCase()} photo`}
          className="absolute inset-0 grid place-items-center text-small text-ink-2 enabled:active:opacity-85 focus-visible:outline-offset-[-4px]"
        >
          {src ? <img src={src} alt={`Your ${label.toLowerCase()} photo`} className="absolute inset-0 size-full object-cover" draggable={false} /> : <span>Add {label.toLowerCase()}</span>}
        </button>
        {busy && (
          <span className="absolute inset-0 z-[2] grid place-items-center bg-canvas/70" role="status">
            <Spinner size={18} />
          </span>
        )}
      </div>
      <p className="mt-2 text-small text-ink">
        {label}
        {kind === "front" && <span className="text-ink-3"> · required</span>}
      </p>
      <p className="mt-0.5 text-[12px] leading-snug text-ink-3">{tip}</p>
      <div className="mt-1 flex items-center gap-1">
        <button
          type="button"
          disabled={disabled}
          onClick={() => camera.current?.click()}
          aria-label={`Take a ${label.toLowerCase()} photo with the camera`}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-small text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-ink disabled:opacity-40"
        >
          <CameraIcon size={16} /> Camera
        </button>
        {src && (
          <button type="button" disabled={disabled} onClick={onRemove} aria-label={`Remove ${label.toLowerCase()} photo`} className="inline-flex min-h-11 items-center rounded-full px-2 text-small text-ink-2 hover:text-danger focus-visible:outline-2 focus-visible:outline-ink disabled:opacity-40">
            Remove
          </button>
        )}
      </div>
      <input ref={file} type="file" accept={IMAGE_ACCEPT} className="sr-only" tabIndex={-1} aria-label={`${label} photo file`} onChange={onChange} />
      <input ref={camera} type="file" accept={IMAGE_ACCEPT} capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={onChange} />
    </div>
  );
}

/** The studio frame the photo lives in (light pane, dark crop corners), in the photo's own shape. */
function Frame({ children, ratio }: { children: React.ReactNode; ratio: string }) {
  return (
    <div className="relative w-full overflow-hidden rounded-[4px] shadow-2" style={{ aspectRatio: ratio }}>
      <div data-theme="light" className="absolute inset-0 overflow-hidden rounded-[inherit] bg-canvas text-ink">
        {children}
        <CropCorners inset={10} size={12} className="z-[6]" />
      </div>
    </div>
  );
}
