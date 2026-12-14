"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/components/ui/cn";
import { CropCorners, HudLabel, PinMark } from "@/components/studio";
import { Block as Section } from "@/components/me/block";
import { CameraIcon } from "@/components/room/icons";
import { Switch } from "@/components/me/field";
import { IMAGE_ACCEPT, toBrowserReadable } from "@/lib/heic-client";
import { MirrorClientError, requestMirrorCheck, type MirrorCandidate, type MirrorResponse, type MirrorWeather } from "./api";

export type MirrorCheckProps = {
  /** Today's intended look (item IDs). Optional: the stylist judges from the photo either way. */
  itemIds?: string[];
  occasion?: string;
  weather?: MirrorWeather | null;
  className?: string;
};

type Phase = { kind: "idle" } | { kind: "camera" } | { kind: "preview" } | { kind: "checking" } | { kind: "done"; result: MirrorResponse } | { kind: "error"; message: string; code: string };

/** Re-encode in the browser: applies orientation, drops EXIF, caps the size before upload. */
async function prepare(file: Blob, maxEdge = 1600): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("encode failed"))), "image/jpeg", 0.88));
}

/**
 * Mirror check: snap (or upload) a photo in today's outfit and get a specific critique from the stylist, shown next to your photo in the mirror.
 * The photo is processed in memory on the server and only stored if "Save to history" is on.
 * <MirrorCheck itemIds={look.itemIds} occasion="Office" weather={report?.forDressing} />
 */
export function MirrorCheck({ itemIds, occasion, weather, className }: MirrorCheckProps) {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [save, setSave] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const captureInput = useRef<HTMLInputElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);

  const stopCamera = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  };

  useEffect(
    () => () => {
      stopCamera();
      abort.current?.abort();
    },
    [],
  );
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const acceptPhoto = async (file: Blob | null | undefined) => {
    if (!file) return;
    try {
      const prepared = await prepare(file instanceof File ? await toBrowserReadable(file) : file);
      setPhoto(prepared);
      setPreview(URL.createObjectURL(prepared));
      setPhase({ kind: "preview" });
    } catch {
      setPhase({ kind: "error", message: "That file doesn't look like a photo this browser can read.", code: "bad-photo" });
    }
  };

  const openCamera = async () => {
    // Phones: the native camera via <input capture> is the best experience.
    if (window.matchMedia("(pointer: coarse)").matches || !navigator.mediaDevices?.getUserMedia) {
      captureInput.current?.click();
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 1600 } }, audio: false });
      stream.current = s;
      setPhase({ kind: "camera" });
      requestAnimationFrame(() => {
        if (video.current) {
          video.current.srcObject = s;
          void video.current.play().catch(() => {});
        }
      });
    } catch {
      captureInput.current?.click();
    }
  };

  const snap = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const ctx = c.getContext("2d")!;
    ctx.translate(c.width, 0);
    ctx.scale(-1, 1); // un-mirror the selfie preview so text on clothes reads correctly
    ctx.drawImage(v, 0, 0);
    stopCamera();
    c.toBlob((b) => void acceptPhoto(b), "image/jpeg", 0.9);
  };

  const check = async () => {
    if (!photo) return;
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setPhase({ kind: "checking" });
    try {
      const result = await requestMirrorCheck({ photo, itemIds, occasion, weather, save }, ctrl.signal);
      if (!ctrl.signal.aborted) setPhase({ kind: "done", result });
    } catch (e) {
      if (ctrl.signal.aborted) return;
      const err = e instanceof MirrorClientError ? e : new MirrorClientError("Couldn't reach the stylist.", "unknown");
      setPhase({ kind: "error", message: err.message, code: err.code });
    }
  };

  const reset = () => {
    stopCamera();
    setPhoto(null);
    setPreview(null);
    setPhase({ kind: "idle" });
  };

  return (
    <Section
      id="mirror-check-title"
      title="Before you walk out"
      className={cn("relative", className)}
      lead={<>Take a full-length photo in today&rsquo;s outfit. The stylist says what works, what to change, and which of your own pieces to swap in.</>}
    >

      <input ref={captureInput} type="file" accept={IMAGE_ACCEPT} capture="user" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => void acceptPhoto(e.target.files?.[0])} />
      <input ref={uploadInput} type="file" accept={IMAGE_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => void acceptPhoto(e.target.files?.[0])} />

      <div className="grid gap-6 sm:grid-cols-[minmax(0,260px)_minmax(0,1fr)] sm:items-start md:gap-10">
        {/* The studio frame: only your photo goes in it. */}
        <div className="studio-stage relative mx-auto aspect-[3/4] w-full max-w-[260px] overflow-hidden rounded-panel sm:mx-0">
          {phase.kind === "camera" ? (
            <video ref={video} playsInline muted className="absolute inset-0 size-full -scale-x-100 object-cover" aria-label="Camera preview" />
          ) : preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="Your outfit photo" className="absolute inset-0 size-full object-cover" />
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-end gap-4 px-6 pb-8 text-center text-ink-3">
              <svg viewBox="0 0 60 120" className="h-[46%] text-ink-3/70" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden>
                <circle cx="30" cy="14" r="8" />
                <path d="M30 23c-10 0-15 3-16 10l-4 36h6l4-28 1 30-2 44h8l3-38 3 38h8l-2-44 1-30 4 28h6l-4-36c-1-7-6-10-16-10z" />
              </svg>
              <p className="text-[13px] leading-snug">Full length, good light, phone at chest height.</p>
            </div>
          )}
          {phase.kind === "checking" && (
            <div className="absolute inset-0 grid place-items-center bg-canvas/60">
              <Spinner size={20} label="Checking your outfit" />
            </div>
          )}
          <span data-theme={preview || phase.kind === "camera" ? "dark" : undefined} className="contents">
            <CropCorners inset={10} size={12} />
          </span>
          <HudLabel className="absolute top-3 right-3 z-[2] rounded-pin bg-canvas/80 px-1.5 py-0.5">
            {phase.kind === "camera" ? "Live" : preview ? "Your photo" : "Mirror"}
          </HudLabel>
        </div>

        <div className="min-w-0">
          {(phase.kind === "idle" || phase.kind === "error") && (
            <div className="flex flex-wrap gap-3">
              <Button onClick={() => void openCamera()} icon={<CameraIcon size={18} />}>
                Take a photo
              </Button>
              <Button variant="secondary" onClick={() => uploadInput.current?.click()}>
                Upload
              </Button>
            </div>
          )}
          {phase.kind === "camera" && (
            <div className="flex flex-wrap gap-3">
              <Button onClick={snap}>Capture</Button>
              <Button variant="ghost" onClick={reset}>
                Cancel
              </Button>
            </div>
          )}
          {(phase.kind === "preview" || phase.kind === "checking") && (
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p id="mirror-save-label" className="font-medium text-ink">
                    Save to history
                  </p>
                  <p className="mt-0.5 text-[13px] leading-snug text-ink-3">Off: the photo is checked, then deleted. On: it is kept in your private Atelier folder.</p>
                </div>
                <Switch label="Save to history" on={save} onChange={setSave} disabled={phase.kind === "checking"} />
              </div>
              <div className="flex flex-wrap gap-3">
                <Button onClick={() => void check()} loading={phase.kind === "checking"}>
                  {phase.kind === "checking" ? "Checking" : "Check my outfit"}
                </Button>
                <Button variant="ghost" onClick={reset} disabled={phase.kind === "checking"}>
                  Retake
                </Button>
              </div>
            </div>
          )}
          {phase.kind === "error" && (
            <p role="alert" className="mt-4 border-l-2 border-danger py-1 pl-3 text-small text-danger">
              {phase.message}
            </p>
          )}
          {phase.kind === "done" && <CritiqueView result={phase.result} onAgain={reset} />}
        </div>
      </div>
    </Section>
  );
}

function CritiqueView({ result, onAgain }: { result: MirrorResponse; onAgain: () => void }) {
  const { critique: c, candidates } = result;
  const byId = new Map(candidates.map((x) => [x.id, x]));
  return (
    <div aria-live="polite">
      <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
        <p className="mono leading-none text-ink">
          <span className="text-[3.5rem]">{c.score}</span>
          <span className="ml-1 text-[18px] text-ink-3">/10</span>
          <span className="sr-only"> out of 10</span>
        </p>
        {/* Ten ticks, the score filled: the meter encodes the score, nothing more. */}
        <span aria-hidden className="mb-2 flex flex-1 gap-1">
          {Array.from({ length: 10 }, (_, i) => (
            <span key={i} className={cn("h-3 flex-1", i < c.score ? "bg-ink" : "bg-line-strong")} />
          ))}
        </span>
      </div>
      <p className="mt-4 text-[1.0625rem] leading-snug text-ink">{c.verdict}</p>

      <Block title="What works" items={c.works} />
      {c.fixes.length > 0 && (
        <div className="mt-8">
          <HudLabel as="h3" tone="ink">
            Changes to make
          </HudLabel>
          <ol className="mt-2 divide-y divide-line border-y border-line">
            {c.fixes.map((f, i) => (
              <li key={i} className="flex gap-3 py-3.5">
                <PinMark n={i + 1} tone="ui" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink">{f.suggestion}</p>
                  {f.why && <p className="mt-0.5 text-small text-ink-2">{f.why}</p>}
                  {f.itemIds.length > 0 && (
                    <ul className="mt-2.5 flex flex-wrap gap-2" aria-label="Pieces to swap in">
                      {f.itemIds
                        .map((id) => byId.get(id))
                        .filter((x): x is MirrorCandidate => Boolean(x))
                        .map((x) => (
                          <PieceChip key={x.id} item={x} />
                        ))}
                    </ul>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
      <Block title="Fit and proportion" items={c.fit} />
      <Block title="Finishing touches" items={c.grooming} />

      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Button variant="secondary" onClick={onAgain}>
          Check again
        </Button>
        {result.savedUrl && <span className="text-small text-ink-3">Saved to history</span>}
      </div>
    </div>
  );
}

function Block({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="mt-8">
      <HudLabel as="h3" tone="ink">
        {title}
      </HudLabel>
      <ul className="mt-2 divide-y divide-line border-y border-line text-ink-2">
        {items.map((t, i) => (
          <li key={i} className="py-2.5">
            {t}
          </li>
        ))}
      </ul>
    </div>
  );
}

function PieceChip({ item }: { item: MirrorCandidate }) {
  return (
    <li className="inline-flex items-center gap-2 rounded-control border border-line-strong bg-surface py-1 pr-3 pl-1 text-small text-ink">
      {item.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.imageUrl} alt="" className="studio-stage size-8 rounded-pin object-contain" />
      ) : (
        <span aria-hidden className="size-8 rounded-pin" style={{ background: item.colors[0]?.hex ?? "var(--surface-2)" }} />
      )}
      {item.name || item.category}
    </li>
  );
}
