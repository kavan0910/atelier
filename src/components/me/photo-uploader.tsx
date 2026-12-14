"use client";
/* eslint-disable @next/next/no-img-element -- private, auth-gated files served from /api/files */
import { useRef, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/components/ui/cn";
import { CropCorners } from "@/components/studio";
import { CloseIcon, PlusIcon } from "@/components/room/icons";
import { deletePhoto, uploadPhoto } from "./api";
import { fileUrl, type ClientProfile } from "./types";
import { IMAGE_ACCEPT } from "@/lib/heic-client";

type BodyKind = "front" | "side" | "back";
const BODY: { kind: BodyKind; label: string; tip: string }[] = [
  { kind: "front", label: "Front", tip: "Face the camera, arms slightly away from your body" },
  { kind: "side", label: "Side", tip: "Turn 90°, arms relaxed" },
  { kind: "back", label: "Back", tip: "Back to the camera, feet hip-width" },
];

function Silhouette({ kind }: { kind: BodyKind | "face" }) {
  if (kind === "face")
    return (
      <svg viewBox="0 0 60 80" className="w-[52%] shrink-0 text-ink-3/70" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden>
        <ellipse cx="30" cy="34" rx="16" ry="21" />
        <path d="M14 78c2-12 8-18 16-18s14 6 16 18" />
      </svg>
    );
  const side = kind === "side";
  return (
    <svg viewBox="0 0 60 120" className="w-[34%] shrink-0 text-ink-3/70" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden>
      <circle cx="30" cy="14" r="8" />
      {side ? (
        <path d="M30 23c-6 0-8 6-8 16l2 30-2 46h7l2-38 2 38h7l-3-46 2-30c0-10-4-16-9-16z" />
      ) : (
        <path d="M30 23c-10 0-15 3-16 10l-4 36h6l4-28 1 30-2 44h8l3-38 3 38h8l-2-44 1-30 4 28h6l-4-36c-1-7-6-10-16-10z" />
      )}
    </svg>
  );
}

function Slot({
  label,
  tip,
  kind,
  src,
  busy,
  onPick,
  onRemove,
}: {
  label: string;
  tip?: string;
  kind: BodyKind | "face";
  src?: string;
  busy: boolean;
  onPick: (f: File) => void;
  onRemove?: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="min-w-0">
      <div className={cn("relative aspect-[3/4] overflow-hidden rounded-panel", src ? "bg-surface-2" : "studio-stage")}>
        {!src && <CropCorners inset={6} size={8} />}
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="group/slot absolute inset-0 grid place-items-center [border-radius:inherit] focus-visible:outline-offset-[-4px]"
          aria-label={src ? `Replace ${label} photo` : `Add ${label} photo`}
        >
          {src ? (
            <img src={src} alt="" className="absolute inset-0 size-full object-cover transition-opacity duration-150 group-active/slot:opacity-80" />
          ) : (
            <span className="absolute inset-0 flex flex-col items-center justify-end gap-[6%] pb-[10%] transition-transform duration-150 group-active/slot:scale-[0.97]">
              <Silhouette kind={kind} />
              <span className="grid size-8 shrink-0 place-items-center rounded-control border border-control text-ink-2 transition-colors group-hover/slot:border-ink group-hover/slot:text-ink">
                <PlusIcon size={16} />
              </span>
            </span>
          )}
          {busy && (
            <span className="absolute inset-0 grid place-items-center bg-canvas/70">
              <Spinner />
            </span>
          )}
        </button>
        {src && onRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove ${label} photo`}
            className="absolute right-0 bottom-0 z-[2] grid size-11 place-items-center text-ink transition-transform active:scale-90"
          >
            <span aria-hidden className="grid size-7 place-items-center rounded-pin bg-canvas/90 ring-1 ring-line-strong">
              <CloseIcon size={14} />
            </span>
          </button>
        )}
      </div>
      <p className="hud mt-2 text-ink">{label}</p>
      {tip && !src && <p className="mt-0.5 text-[12px] leading-snug text-ink-3">{tip}</p>}
      <input
        ref={input}
        type="file"
        accept={IMAGE_ACCEPT}
        capture={kind === "face" ? "user" : "environment"}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onPick(f);
        }}
      />
    </div>
  );
}

export function PhotoUploader({ profile, onProfile, className }: { profile: ClientProfile; onProfile: (p: ClientProfile) => void; className?: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (key: string, fn: () => Promise<ClientProfile>) => {
    setBusy(key);
    setError(null);
    try {
      onProfile(await fn());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={className}>
      <h3 className="hud mb-3">Body photos</h3>
      <div className="grid max-w-[600px] grid-cols-3 gap-3 md:gap-4">
        {BODY.map((b) => (
          <Slot
            key={b.kind}
            kind={b.kind}
            label={b.label}
            tip={b.tip}
            src={profile.bodyPhotos[b.kind] ? fileUrl(profile.bodyPhotos[b.kind]!) : undefined}
            busy={busy === b.kind}
            onPick={(f) => run(b.kind, () => uploadPhoto(b.kind, f))}
            onRemove={() => run(b.kind, () => deletePhoto({ kind: b.kind }))}
          />
        ))}
      </div>
      <h3 className="hud mt-8 mb-3">Face photos</h3>
      <div className="grid max-w-[600px] grid-cols-4 gap-3 sm:grid-cols-5 md:gap-4">
        {profile.facePhotos.map((p, i) => (
          <Slot key={p} kind="face" label={`Face ${i + 1}`} src={fileUrl(p)} busy={busy === p} onPick={(f) => run("face", () => uploadPhoto("face", f))} onRemove={() => run(p, () => deletePhoto({ path: p }))} />
        ))}
        {profile.facePhotos.length < 5 && (
          <Slot kind="face" label="Add face" tip="Even light, no sunglasses" busy={busy === "face"} onPick={(f) => run("face", () => uploadPhoto("face", f))} />
        )}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-small text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
