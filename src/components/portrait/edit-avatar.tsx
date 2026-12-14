"use client";
/* eslint-disable @next/next/no-img-element -- private, auth-gated files and local previews */
import { useEffect, useRef, useState } from "react";
import { uploadPhoto } from "@/components/me/api";
import { fileUrl, type ClientProfile } from "@/components/me/types";
import { CameraIcon } from "@/components/room/icons";
import { CropCorners } from "@/components/studio/hud";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Sheet } from "@/components/ui/sheet";
import { CaptureLink } from "@/components/capture/capture-link";
import { Spinner } from "@/components/ui/spinner";
import { IMAGE_ACCEPT, isImageFile, toBrowserReadable } from "@/lib/heic-client";
import { PortraitClientError, avatarEdit, fetchAvatarPhotos, fetchPortraitStatus, requestPortrait, type BodyPhotoSet } from "./api";

type Kind = "front" | "side" | "back";
const SLOTS: { kind: Kind; label: string; tip: string }[] = [
  { kind: "front", label: "Front", tip: "Face the camera, arms slightly away from your body." },
  { kind: "side", label: "Side", tip: "Turn a quarter, arms relaxed." },
  { kind: "back", label: "Back", tip: "Back to the camera, feet hip-width apart." },
];
const BUSY_RETRY_MS = 3000;
const BUSY_RETRIES = 20;

type Pick = { file: File; url: string };
type Phase =
  | { kind: "loading" }
  | { kind: "edit" }
  | { kind: "saving"; step: string }
  /** The new avatar next to the old one (either may be missing: then the photo stands in). */
  | { kind: "compare"; before: string | null; after: string | null; renderError?: string }
  /** No Gemini key: photos replaced, nothing to render. */
  | { kind: "no-key" }
  | { kind: "renders-off" }
  /** An edit from earlier was never decided. */
  | { kind: "undecided"; previous: BodyPhotoSet; current: BodyPhotoSet };

export type EditAvatarProps = {
  open: boolean;
  onClose: () => void;
  /** Photos changed (saved, kept or reverted): the profile as it is now. */
  onChanged?: (profile: ClientProfile | null) => void;
};

/**
 * Edit your avatar: replace the front, side or back photo (camera or file, HEIC fine), preview them in the
 * mirror with a head-to-toe framing guide, then rebuild. The previous photos are kept aside on the server until
 * you choose: the new base portrait renders and stands next to the old one, with Keep new and Go back to
 * previous. Without a Gemini key the photos are still replaced and the sheet says the key is needed to see it.
 */
export function EditAvatar({ open, onClose, onChanged }: EditAvatarProps) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [current, setCurrent] = useState<BodyPhotoSet>({});
  const [picks, setPicks] = useState<Partial<Record<Kind, Pick>>>({});
  const [guide, setGuide] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState(false);
  const alive = useRef(0);
  const onChangedRef = useRef(onChanged);
  useEffect(() => {
    onChangedRef.current = onChanged;
  });

  // Each open: what's there now, and whether an earlier edit is still undecided.
  useEffect(() => {
    if (!open) return;
    const run = ++alive.current;
    const ctrl = new AbortController();
    /* eslint-disable react-hooks/set-state-in-effect -- opening resets the sheet */
    setPhase({ kind: "loading" });
    setError(null);
    setPicks({});
    /* eslint-enable react-hooks/set-state-in-effect */
    fetchAvatarPhotos(ctrl.signal)
      .then((d) => {
        if (run !== alive.current) return;
        setCurrent(d.bodyPhotos);
        setPhase(d.previous ? { kind: "undecided", previous: d.previous, current: d.bodyPhotos } : { kind: "edit" });
      })
      .catch((e) => {
        if (ctrl.signal.aborted) return;
        setError(e instanceof Error ? e.message : "Your photos couldn't be loaded.");
        setPhase({ kind: "edit" });
      });
    return () => ctrl.abort();
  }, [open]);

  // Free the local previews when they're replaced, undone, or the sheet goes away.
  const urls = useRef(new Set<string>());
  useEffect(() => {
    const set = urls.current;
    return () => set.forEach((u) => URL.revokeObjectURL(u));
  }, []);
  const forget = (p?: Pick) => {
    if (!p) return;
    URL.revokeObjectURL(p.url);
    urls.current.delete(p.url);
  };

  const pick = async (kind: Kind, f: File) => {
    if (!isImageFile(f)) return setError("That file isn't a photo. JPEG, PNG, WebP and HEIC work.");
    setError(null);
    const readable = await toBrowserReadable(f);
    const url = URL.createObjectURL(readable);
    urls.current.add(url);
    setPicks((p) => {
      forget(p[kind]);
      return { ...p, [kind]: { file: readable, url } };
    });
  };
  const unpick = (kind: Kind) =>
    setPicks((p) => {
      const next = { ...p };
      forget(next[kind]);
      delete next[kind];
      return next;
    });

  const changed = SLOTS.filter((s) => picks[s.kind]).map((s) => s.kind);
  const canRebuild = changed.length > 0 && (Boolean(current.front) || Boolean(picks.front));

  const rebuild = async () => {
    const run = alive.current;
    setError(null);
    try {
      setPhase({ kind: "saving", step: "Saving your photos." });
      const before = await fetchPortraitStatus(null);
      await avatarEdit("begin");
      let profile: ClientProfile | null = null;
      for (const kind of changed) profile = await uploadPhoto(kind, picks[kind]!.file);
      if (run !== alive.current) return;
      if (profile) setCurrent(profile.bodyPhotos);
      onChangedRef.current?.(profile);
      const oldFront = before.angles.front ?? (before.photoUrl || null);
      if (!before.provider) return setPhase({ kind: "no-key" });
      // New renders are opt-in (they cost money): save the photos, don't render a new avatar.
      if (!before.rendering) return setPhase({ kind: "renders-off" });

      setPhase({ kind: "saving", step: "Rendering your new avatar. Usually 10 to 40 seconds." });
      let after: string | null = null;
      let renderError: string | undefined;
      for (let tries = 0; ; tries++) {
        try {
          after = (await requestPortrait(null, "front")).imageUrl;
          break;
        } catch (e) {
          if (e instanceof PortraitClientError && e.code === "busy" && tries < BUSY_RETRIES) {
            setPhase({ kind: "saving", step: "Waiting for another render to finish." });
            await new Promise((r) => setTimeout(r, BUSY_RETRY_MS));
            if (run !== alive.current) return;
            continue;
          }
          renderError = e instanceof Error ? e.message : "The new avatar couldn't be rendered.";
          break;
        }
      }
      if (run !== alive.current) return;
      setPhase({ kind: "compare", before: oldFront, after: after ?? (profile?.bodyPhotos.front ? fileUrl(profile.bodyPhotos.front) : null), renderError });
    } catch (e) {
      if (run !== alive.current) return;
      setError(e instanceof Error ? e.message : "Your photos couldn't be saved.");
      setPhase({ kind: "edit" });
    }
  };

  const decide = async (action: "commit" | "revert") => {
    setDeciding(true);
    setError(null);
    try {
      const r = await avatarEdit<ClientProfile>(action);
      onChangedRef.current?.(r.profile);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setDeciding(false);
    }
  };

  const decision = (keepLabel = "Keep new") => (
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => decide("commit")} disabled={deciding}>
        {keepLabel}
      </Button>
      <Button variant="secondary" onClick={() => decide("revert")} disabled={deciding}>
        Go back to previous
      </Button>
    </div>
  );

  let body: React.ReactNode;
  switch (phase.kind) {
    case "loading":
      body = (
        <p role="status" className="flex items-center gap-2.5 py-10 text-ink-2">
          <Spinner size={14} /> Loading your photos.
        </p>
      );
      break;
    case "saving":
      body = (
        <div className="py-6">
          <PhotoRow current={current} picks={picks} guide={false} />
          <p role="status" className="mt-6 flex items-center gap-2.5 text-ink-2">
            <Spinner size={14} /> {phase.step}
          </p>
        </div>
      );
      break;
    case "no-key":
      body = (
        <div className="space-y-5 py-2">
          <PhotoRow current={current} picks={{}} guide={false} />
          <p className="text-ink" data-testid="edit-avatar-no-key">
            Your new photos are saved. Seeing your new avatar needs a Gemini key: add one in Me → AI.
          </p>
          <p className="text-small text-ink-3">Your previous photos are kept until you choose.</p>
          {decision("Keep new photos")}
        </div>
      );
      break;
    case "renders-off":
      body = (
        <div className="space-y-5 py-2">
          <PhotoRow current={current} picks={{}} guide={false} />
          <p className="text-ink" data-testid="edit-avatar-renders-off">
            Your new photos are saved. New portrait renders are off, so no new avatar was made. Turn them on in Me &gt; AI to see it.
          </p>
          <p className="text-small text-ink-3">Your previous photos are kept until you choose.</p>
          {decision("Keep new photos")}
        </div>
      );
      break;
    case "compare":
      body = (
        <div className="space-y-5 py-2">
          <div className="grid grid-cols-2 gap-3">
            <Side label="Before" src={phase.before} />
            <Side label="New" src={phase.after} highlight />
          </div>
          {phase.renderError ? (
            <p role="alert" className="text-danger">
              {phase.renderError} Your new photos are saved; the avatar can render again later.
            </p>
          ) : (
            <p className="text-small text-ink-2">Your looks render again from the new photos when you open them.</p>
          )}
          {decision()}
        </div>
      );
      break;
    case "undecided":
      body = (
        <div className="space-y-5 py-2">
          <p className="text-ink">You changed your photos earlier and haven&apos;t chosen yet.</p>
          <div className="grid grid-cols-2 gap-3">
            <Side label="Previous front" src={phase.previous.front ? fileUrl(phase.previous.front) : null} />
            <Side label="New front" src={phase.current.front ? fileUrl(phase.current.front) : null} highlight />
          </div>
          {decision()}
        </div>
      );
      break;
    default:
      body = (
        <div className="space-y-5 pb-2">
          <PhotoRow current={current} picks={picks} guide={guide} onPick={pick} onUnpick={unpick} />
          <div className="flex items-center justify-between gap-3">
            <p className="text-small text-ink-3">Tap a photo to replace it. Nothing changes until you rebuild.</p>
            <button
              type="button"
              aria-pressed={guide}
              onClick={() => setGuide((g) => !g)}
              className="min-h-11 shrink-0 rounded-full px-3 text-small text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
            >
              {guide ? "Hide guide" : "Show guide"}
            </button>
          </div>
          <ul className="space-y-1.5 text-small text-ink-2">
            <li>Whole body in frame, head to toe, inside the guide.</li>
            <li>A plain wall and even daylight. No mirror selfies.</li>
            <li>Fitted clothes, so your shape reads clearly.</li>
          </ul>
          <Button onClick={rebuild} disabled={!canRebuild} block>
            Rebuild my avatar
          </Button>
          <CaptureLink from="me" compact />
        </div>
      );
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Edit your avatar"
      description={phase.kind === "edit" ? "Replace your front, side or back photo, then rebuild. You can go back afterwards." : undefined}
    >
      <div data-testid="edit-avatar">
        {error && (
          <p role="alert" className="mb-4 text-danger">
            {error}
          </p>
        )}
        {body}
      </div>
    </Sheet>
  );
}

function PhotoRow({
  current,
  picks,
  guide,
  onPick,
  onUnpick,
}: {
  current: BodyPhotoSet;
  picks: Partial<Record<Kind, Pick>>;
  guide: boolean;
  onPick?: (k: Kind, f: File) => void;
  onUnpick?: (k: Kind) => void;
}) {
  return (
    <div className="grid grid-cols-3 gap-3">
      {SLOTS.map((s) => (
        <PhotoSlot
          key={s.kind}
          kind={s.kind}
          label={s.label}
          tip={s.tip}
          src={picks[s.kind]?.url ?? (current[s.kind] ? fileUrl(current[s.kind]!) : null)}
          isNew={Boolean(picks[s.kind])}
          guide={guide}
          onPick={onPick && ((f) => onPick(s.kind, f))}
          onUnpick={onUnpick && (() => onUnpick(s.kind))}
        />
      ))}
    </div>
  );
}

function PhotoSlot({
  kind,
  label,
  tip,
  src,
  isNew,
  guide,
  onPick,
  onUnpick,
}: {
  kind: Kind;
  label: string;
  tip: string;
  src: string | null;
  isNew: boolean;
  guide: boolean;
  onPick?: (f: File) => void;
  onUnpick?: () => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const onChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) onPick?.(f);
  };
  return (
    <div className="min-w-0">
      <PhotoFrame className={cn(!src && "bg-surface", isNew && "ring-2 ring-ink ring-inset")}>
        <button
          type="button"
          disabled={!onPick}
          onClick={() => file.current?.click()}
          aria-label={src ? `Replace ${label.toLowerCase()} photo` : `Add ${label.toLowerCase()} photo`}
          className="group/slot absolute inset-0 [border-radius:inherit] focus-visible:outline-offset-[-4px] enabled:active:opacity-85"
        >
          {src && <img src={src} alt={isNew ? `New ${label.toLowerCase()} photo` : `Your ${label.toLowerCase()} photo`} className="absolute inset-0 size-full object-cover" draggable={false} />}
          {(guide || !src) && <FramingGuide kind={kind} faint={Boolean(src)} />}
        </button>
        {isNew && (
          <span className="pointer-events-none absolute inset-x-0 top-[14%] z-[2] flex justify-center">
            <span className="hud rounded-pin bg-inverse px-2 py-1 text-on-inverse">New</span>
          </span>
        )}
        {isNew && onUnpick && (
          <span className="absolute inset-x-0 bottom-1 z-[2] flex justify-center">
            <button
              type="button"
              onClick={onUnpick}
              aria-label={`Undo the new ${label.toLowerCase()} photo`}
              className="min-h-9 rounded-full border border-line-strong bg-canvas/85 px-3 text-small text-ink-2 transition-transform active:scale-95 hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
            >
              Undo
            </button>
          </span>
        )}
      </PhotoFrame>
      <p className="mt-2 text-center text-small text-ink">{label}</p>
      {onPick && <p className="mt-0.5 text-center text-[12px] leading-snug text-ink-3">{tip}</p>}
      {onPick && (
        <div className="mt-1 flex flex-col items-center">
          <button
            type="button"
            onClick={() => camera.current?.click()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-small text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
            aria-label={`Take a ${label.toLowerCase()} photo with the camera`}
          >
            <CameraIcon size={16} /> Camera
          </button>
        </div>
      )}
      <input ref={file} type="file" accept={IMAGE_ACCEPT} className="sr-only" tabIndex={-1} aria-label={`${label} photo file`} onChange={onChange} />
      <input ref={camera} type="file" accept={IMAGE_ACCEPT} capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={onChange} />
    </div>
  );
}

/** Head-to-toe framing: a dashed figure with marks where the head and feet should sit (8% in from each edge). */
function FramingGuide({ kind, faint }: { kind: Kind; faint: boolean }) {
  const side = kind === "side";
  return (
    <svg viewBox="0 0 60 80" preserveAspectRatio="none" className={cn("pointer-events-none absolute inset-0 size-full text-ink", faint ? "opacity-45" : "opacity-35")} aria-hidden>
      <g fill="none" stroke="currentColor" strokeWidth="0.5" strokeDasharray="1.6 1.2" vectorEffect="non-scaling-stroke">
        <path d="M18 6.4h24M18 73.6h24" strokeDasharray="none" />
        <ellipse cx="30" cy="11.5" rx={side ? 3.6 : 4.2} ry="5" />
        {side ? (
          <path d="M30 16.8c-3.6 0-5 3.6-5 9.6l1.2 18-1.2 29h4.2l1.2-24 1.2 24h4.2l-1.8-29 1.2-18c0-6-2.4-9.6-5.4-9.6z" />
        ) : (
          <path d="M30 16.8c-6 0-9 1.8-9.6 6l-2.4 21.6h3.6l2.4-16.8.6 18-1.2 28h4.8l1.8-24 1.8 24h4.8l-1.2-28 .6-18 2.4 16.8h3.6l-2.4-21.6c-.6-4.2-3.6-6-9.6-6z" />
        )}
      </g>
    </svg>
  );
}

function Side({ label, src, highlight }: { label: string; src: string | null; highlight?: boolean }) {
  return (
    <figure className="min-w-0">
      <PhotoFrame className={cn(!src && "bg-surface", highlight && "ring-2 ring-ink ring-inset")}>
        {src ? <img src={src} alt={`${label} avatar`} className="absolute inset-0 size-full object-cover" /> : <span className="absolute inset-0 grid place-items-center text-small text-ink-3">No render</span>}
      </PhotoFrame>
      <figcaption className={cn("mt-2 text-center text-small", highlight ? "text-ink" : "text-ink-2")}>{label}</figcaption>
    </figure>
  );
}

/** A body photo or a render in a studio frame: 3:4, square-cut, HUD crop corners on the studio sweep. */
function PhotoFrame({ children, className }: { children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("studio-stage relative aspect-[3/4] overflow-hidden rounded-[4px]", className)}>
      {children}
      <CropCorners inset={8} size={10} className="z-[3]" />
    </div>
  );
}
