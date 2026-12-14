"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLenis } from "@/components/shell/smooth-scroll";
import { CropCorners, HudLabel } from "@/components/studio";
import { CloseIcon } from "@/components/room/icons";
import { PortraitViewer } from "@/components/portrait/portrait-viewer";
import { fetchPortraitStatus, type PortraitStatusDTO } from "@/components/portrait/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Chip } from "@/components/ui/chip";
import { Spinner } from "@/components/ui/spinner";
import { CompareSlider } from "./compare-slider";
import { CurtainReveal } from "./curtain-reveal";
import { TryOnClientError, requestTryOn, type TryOnErrorCode, type TryOnRenderDTO, type TryOnUsage } from "./api";

export type TryOnViewerProps = {
  open: boolean;
  onClose: () => void;
  itemIds: string[];
  /** Plaque context, e.g. "Look 2, Elevated". */
  title?: string;
  /** Called whenever the server reports new usage numbers (try-on and portrait share one daily cap). */
  onUsage?: (u: TryOnUsage) => void;
};

/**
 * turn: the photo-real portrait in this look, which you drag to turn (Gemini).
 * compare: the portrait's front against your original photo.
 * flat: the classic try-on on your own front photo (Gemini or FASHN). Also the path that explains a missing photo or key.
 */
type Mode = "turn" | "compare" | "flat";

type FlatState =
  | { kind: "idle" }
  | { kind: "loading"; regenerating: boolean }
  | { kind: "ready"; render: TryOnRenderDTO; n: number }
  | { kind: "error"; code: TryOnErrorCode; message: string };

/** The frame's size: as tall as the screen allows, never wider than the phone. */
const MIRROR_W = "w-[min(calc(100vw-3rem),calc((100dvh-19rem)*0.75),460px)]";

/**
 * The studio frame a render sits in: the sweep behind, HUD crop corners on top (light ink over the photo, which
 * has its own backdrop), a mono label in the corner.
 */
function StudioFrame({ children, label, className }: { children: ReactNode; label?: string; className?: string }) {
  return (
    <div className={cn("studio-stage relative aspect-[3/4] overflow-hidden rounded-panel", className)}>
      {children}
      <span data-theme="dark" className="contents">
        <CropCorners inset={10} size={14} className="z-[4] [&>span]:border-ink" />
      </span>
      {label && <HudLabel className="absolute top-3 left-3 z-[4] rounded-pin bg-canvas/80 px-1.5 py-0.5 !text-ink">{label}</HudLabel>}
    </div>
  );
}

/**
 * "See it on me". With a front photo and a Gemini key it opens on your turning portrait in this look; you can
 * compare it with your original photo, or switch to the flat try-on on that photo. Without them it falls back to
 * the flat try-on, which explains what's missing. Save, share, regenerate.
 */
export function TryOnViewer({ open, onClose, itemIds, title, onUsage }: TryOnViewerProps) {
  const [mounted, setMounted] = useState(false);
  const [portrait, setPortrait] = useState<PortraitStatusDTO | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [front, setFront] = useState<string | null>(null);
  const [flat, setFlat] = useState<FlatState>({ kind: "idle" });
  const [flatCompare, setFlatCompare] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const lenis = useLenis();
  const abort = useRef<AbortController | null>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const idsKey = itemIds.join(",");

  // Portal target only exists on the client.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);

  const runFlat = useCallback(
    async (regenerate: boolean) => {
      abort.current?.abort();
      const ctrl = new AbortController();
      abort.current = ctrl;
      setFlat({ kind: "loading", regenerating: regenerate });
      setFlatCompare(false);
      try {
        const render = await requestTryOn(idsKey.split(",").filter(Boolean), regenerate, ctrl.signal);
        if (ctrl.signal.aborted) return;
        onUsage?.(render.usage);
        setFlat((prev) => ({ kind: "ready", render, n: prev.kind === "ready" ? prev.n + 1 : 1 }));
      } catch (e) {
        if (ctrl.signal.aborted) return;
        const err = e instanceof TryOnClientError ? e : new TryOnClientError("Couldn't reach the try-on service.", "unknown");
        setFlat({ kind: "error", code: err.code, message: err.message });
      }
    },
    [idsKey, onUsage],
  );

  // Opening decides the view: the turning portrait when it can be made, otherwise the flat try-on.
  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    /* eslint-disable react-hooks/set-state-in-effect -- opening resets the dialog */
    setMode(null);
    setFlat({ kind: "idle" });
    setFront(null);
    /* eslint-enable react-hooks/set-state-in-effect */
    fetchPortraitStatus(idsKey.split(",").filter(Boolean), ctrl.signal)
      .then((s) => {
        setPortrait(s);
        setMode(s.hasPhoto && s.provider ? "turn" : "flat");
      })
      .catch(() => !ctrl.signal.aborted && setMode("flat"));
    return () => {
      ctrl.abort();
      abort.current?.abort();
    };
  }, [open, idsKey]);

  // The flat try-on renders when that view is first shown.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- starts a render (or returns the cached one)
    if (open && mode === "flat" && flat.kind === "idle") void runFlat(false);
  }, [open, mode, flat.kind, runFlat]);

  useEffect(() => {
    if (!open) return;
    lenis?.stop();
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    const returnFocus = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      lenis?.start();
      document.documentElement.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
      returnFocus?.focus?.();
    };
  }, [open, lenis, onClose]);

  const flash = (msg: string) => {
    setNote(msg);
    window.setTimeout(() => setNote((n) => (n === msg ? null : n)), 2600);
  };

  const render = flat.kind === "ready" ? flat.render : null;
  const image = mode === "flat" ? (render?.imageUrl ?? null) : front;

  const share = async () => {
    if (!image) return;
    try {
      const blob = await (await fetch(image)).blob();
      const file = new File([blob], `atelier-look.${blob.type.split("/")[1] || "png"}`, { type: blob.type });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: "Today's look, Atelier" });
        return;
      }
      downloadBlob(blob, file.name);
      flash("Sharing isn't available here, so the image was saved instead.");
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") flash("Couldn't share the image.");
    }
  };

  const save = async () => {
    if (!image) return;
    try {
      const blob = await (await fetch(image)).blob();
      downloadBlob(blob, `atelier-look.${blob.type.split("/")[1] || "png"}`);
    } catch {
      flash("Couldn't save the image.");
    }
  };

  if (!mounted || !open) return null;

  const usage = render?.usage ?? portrait?.usage;
  const canTurn = Boolean(portrait?.hasPhoto && portrait.provider);
  const status =
    mode === null
      ? "Opening"
      : mode === "turn"
        ? "Portrait in this look"
        : mode === "compare"
          ? "Portrait and your photo"
          : render
            ? render.cached
              ? "Saved try-on"
              : "New try-on"
            : flat.kind === "error"
              ? "Try-on unavailable"
              : "Rendering";

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="See it on me"
      className="studio-stage fixed inset-0 z-[90] flex flex-col overflow-y-auto text-ink motion-safe:animate-[atelier-rise_240ms_var(--ease)_both]"
    >
      <header className="relative z-10 flex items-center justify-between gap-4 px-4 pt-[max(env(safe-area-inset-top),0.75rem)] pb-2 md:px-10 md:pt-6">
        <div className="flex min-w-0 flex-col items-start gap-1">
          <HudLabel className="max-w-full truncate">See it on me</HudLabel>
          <p className="display max-w-full truncate text-heading text-ink">{title ?? "This look"}</p>
          <p className="mono text-[12px] text-ink-2" aria-live="polite">
            {status}
          </p>
        </div>
        <button
          ref={closeBtn}
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="grid size-11 shrink-0 place-items-center rounded-control border border-control bg-surface text-ink transition-[border-color,transform] duration-[var(--dur-press)] ease-[var(--ease)] hover:border-ink active:scale-95"
        >
          <CloseIcon size={18} />
        </button>
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center px-4 pt-2 pb-4 md:px-10">
        {mode === null ? (
          <div role="status" className="flex items-center gap-3 text-small text-ink-2">
            <Spinner size={16} />
            <span>Opening.</span>
          </div>
        ) : mode === "turn" ? (
          <PortraitViewer itemIds={itemIds} caption={title} regenerate archClassName={MIRROR_W} onFront={setFront} onUsage={onUsage} />
        ) : mode === "compare" ? (
          <StudioFrame className={MIRROR_W}>
            {front && portrait?.photoUrl ? (
              <div className="absolute inset-0">
                <CompareSlider
                  beforeLabel="Your photo"
                  afterLabel="Portrait"
                  // eslint-disable-next-line @next/next/no-img-element
                  before={<img src={portrait.photoUrl} alt="Your original photo" className="size-full object-cover" draggable={false} />}
                  // eslint-disable-next-line @next/next/no-img-element
                  after={<img src={front} alt="Your portrait in this look (AI render)" className="size-full object-cover" draggable={false} />}
                />
              </div>
            ) : (
              <p className="absolute inset-x-6 top-1/2 -translate-y-1/2 text-center text-small text-ink-2">The portrait&rsquo;s front view is still rendering. Switch back to Turn around to watch it arrive.</p>
            )}
          </StudioFrame>
        ) : flat.kind === "error" ? (
          <ErrorPanel code={flat.code} message={flat.message} onRetry={() => void runFlat(false)} onClose={onClose} />
        ) : (
          <>
            <StudioFrame className={MIRROR_W} label={render ? (flatCompare && render.personUrl ? "Compare" : "Try-on") : undefined}>
              {render &&
                (!flatCompare || !render.personUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={flat.kind === "ready" ? flat.n : 0} src={render.imageUrl} alt="You wearing this look (AI try-on render)" className="absolute inset-0 size-full object-cover" draggable={false} />
                ) : (
                  <div className="absolute inset-0">
                    <CompareSlider
                      beforeLabel="Your photo"
                      // eslint-disable-next-line @next/next/no-img-element
                      before={<img src={render.personUrl} alt="Your original photo" className="size-full object-cover" draggable={false} />}
                      // eslint-disable-next-line @next/next/no-img-element
                      after={<img src={render.imageUrl} alt="You wearing this look (AI try-on render)" className="size-full object-cover" draggable={false} />}
                    />
                  </div>
                ))}
              <CurtainReveal open={!!render} delay={120} />
            </StudioFrame>
            {flat.kind === "loading" && (
              <div role="status" className="mt-5 flex items-center gap-3 text-small text-ink-2">
                <Spinner size={16} />
                <span>{flat.regenerating ? "Rendering another take." : "Rendering the try-on."} Usually 10 to 40 seconds.</span>
              </div>
            )}
          </>
        )}
      </div>

      <footer className="relative z-10 px-4 pt-1 pb-[max(env(safe-area-inset-bottom),1rem)] md:px-10 md:pb-8">
        {mode !== null && !(mode === "flat" && flat.kind === "error" && !canTurn) && (
          <div className="mx-auto flex max-w-3xl flex-col items-center gap-3 md:flex-row md:justify-between">
            <div role="group" aria-label="View" className="flex flex-wrap justify-center gap-2">
              {canTurn && (
                <>
                  <Chip selected={mode === "turn"} onClick={() => setMode("turn")}>
                    Turn around
                  </Chip>
                  <Chip selected={mode === "compare"} disabled={!front} onClick={() => setMode("compare")} className="disabled:opacity-40">
                    Compare with your photo
                  </Chip>
                </>
              )}
              <Chip selected={mode === "flat" && !flatCompare} onClick={() => (setMode("flat"), setFlatCompare(false))}>
                Flat try-on
              </Chip>
              {mode === "flat" && render?.personUrl && (
                <Chip selected={flatCompare} onClick={() => setFlatCompare(true)}>
                  Try-on and your photo
                </Chip>
              )}
            </div>
            <div className="flex items-center justify-center gap-2">
              <Button variant="ghost" size="sm" onClick={save} disabled={!image}>
                Save
              </Button>
              <Button variant="ghost" size="sm" onClick={share} disabled={!image}>
                Share
              </Button>
              {mode === "flat" && render && (
                <Button variant="primary" size="sm" onClick={() => void runFlat(true)} disabled={usage?.remaining === 0} title={usage?.remaining === 0 ? "Daily limit reached" : undefined}>
                  Regenerate
                </Button>
              )}
            </div>
          </div>
        )}
        {mode !== null && (render || mode !== "flat") && (
          <p className="mono mt-3 text-center text-[12px] text-ink-3">
            {usage ? `${usage.remaining} of ${usage.limit} renders left today. ` : ""}
            {mode === "flat" && render ? `AI render by ${render.provider}, so the fit is approximate.` : "AI portrait by Gemini from your photos, so the fit is approximate."}
          </p>
        )}
        {note && (
          <p className="mt-2 text-center text-small text-ink-2" aria-live="polite">
            {note}
          </p>
        )}
      </footer>
    </div>,
    document.body,
  );
}

function ErrorPanel({ code, message, onRetry, onClose }: { code: TryOnErrorCode; message: string; onRetry: () => void; onClose: () => void }) {
  const heading =
    code === "no-photo"
      ? "We need a photo of you."
      : code === "no-provider"
        ? "Try-on is off."
        : code === "cap"
          ? "Daily limit reached."
          : code === "busy"
            ? "The last render is still running."
            : "The render failed.";
  return (
    <div className="flex max-w-md flex-col items-center text-center">
      <h2 className="display text-title text-ink">{heading}</h2>
      <p className="mt-3 text-ink-2">{message}</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        {code === "no-photo" && (
          <Button href="/me" variant="primary">
            Add a photo in Me
          </Button>
        )}
        {(code === "failed" || code === "busy" || code === "unknown") && (
          <Button variant="primary" onClick={onRetry}>
            Try again
          </Button>
        )}
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
}

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
