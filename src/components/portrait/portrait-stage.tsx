"use client";
import { useRef, useState, type ReactNode } from "react";
import { CropCorners } from "@/components/studio/hud";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/components/ui/cn";
import type { Angle } from "@/lib/portrait/angles";
import type { Frames } from "./api";
import { LineFigure } from "./line-figure";
import { PortraitFullscreen } from "./portrait-fullscreen";
import { Turntable, type TurntableHandle } from "./turntable";

export type PortraitContent =
  | { kind: "blank" }
  | { kind: "figure" }
  | { kind: "photo"; src: string; alt: string }
  | {
      kind: "turntable";
      frames: Frames;
      pending: readonly Angle[];
      onRest?: (a: Angle) => void;
      /** A zoom settled on an angle (level, and the most this frame can take): the viewer may ask for a 2K frame. */
      onZoom?: (a: Angle, level: number, max: number) => void;
      /** Angles whose 2K frame is on its way. */
      sharpening?: readonly Angle[];
      resetKey?: string;
      label: string;
    };

export type PortraitStageProps = {
  content: PortraitContent;
  /** The frame stays covered (a graphite pane) while the first render is made. */
  curtainClosed?: boolean;
  /** Sizes the frame (it fills its box). */
  archClassName?: string;
  ratio?: string | null;
  /** The line under the mirror, e.g. "Look 1, Safe. Drag to turn." */
  caption?: ReactNode;
  /** Literal progress text; replaces the caption and shows a spinner. */
  status?: ReactNode;
  error?: { message: string; onRetry?: () => void } | null;
  note?: ReactNode;
  actions?: ReactNode;
  className?: string;
  /** Allow the full-screen fitting mode (default true). */
  expandable?: boolean;
  /** Title of the fitting mode, e.g. "Look 1, Safe". */
  fittingTitle?: ReactNode;
  /** Extra controls in the fitting mode's top bar; `close` leaves fitting mode first (e.g. to open a sheet). */
  fittingActions?: (close: () => void) => ReactNode;
};

/**
 * The portrait in its studio frame: whatever stands in it (your turning portrait, your photo, or the line-drawn
 * stand-in), a graphite cover that lifts for the first reveal, and one line of literal text under it.
 * Presentational only; PortraitViewer drives it from the API, and /dev/stage drives it from fixtures.
 *
 * The frame is a framed photograph, not an arch: the renders carry their own light studio backdrop (~#F3F4F6, the
 * light canvas), so the pane is light in both themes (`data-theme="light"`, dark crop corners) and the render meets
 * it without a seam, with the page-theme shadow outside it. A dark pane would show a seam around every render.
 */
export function PortraitStage({
  content,
  curtainClosed = false,
  archClassName,
  ratio = "3/4",
  caption,
  status,
  error,
  note,
  actions,
  className,
  expandable = true,
  fittingTitle,
  fittingActions,
}: PortraitStageProps) {
  const [full, setFull] = useState(false);
  const [angle, setAngle] = useState<Angle>("front");
  const inline = useRef<TurntableHandle>(null);
  const tt = content.kind === "turntable" ? content : null;
  return (
    <div className={cn("flex flex-col items-center", className)}>
      <div className={cn("relative rounded-[4px] shadow-2", archClassName)} style={ratio ? { aspectRatio: ratio } : undefined}>
        <div data-theme="light" className="absolute inset-0 overflow-hidden rounded-[inherit] bg-canvas text-ink">
          {content.kind === "figure" && (
            <div className="absolute inset-0 flex items-end justify-center pb-[7%]" data-portrait="figure">
              <LineFigure className="h-[86%] w-auto" />
            </div>
          )}
          {content.kind === "photo" && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={content.src} alt={content.alt} className="absolute inset-0 size-full object-cover" draggable={false} data-portrait="photo" />
          )}
          {content.kind === "turntable" && (
            <Turntable
              handleRef={inline}
              frames={content.frames}
              pending={content.pending}
              onZoom={content.onZoom}
              sharpening={content.sharpening}
              resetKey={content.resetKey}
              label={content.label}
              onExpand={expandable ? () => setFull(true) : undefined}
              onRest={(a) => {
                setAngle(a);
                content.onRest?.(a);
              }}
            />
          )}
          <span
            aria-hidden
            className={cn(
              "pointer-events-none absolute inset-0 z-[3] bg-canvas transition-opacity duration-[var(--dur-move)] ease-[var(--ease)]",
              curtainClosed ? "opacity-100" : "opacity-0 delay-100",
            )}
          />
          <CropCorners inset={10} size={12} className="z-[4]" />
        </div>
      </div>

      <div className="mt-4 flex min-h-6 w-full max-w-[26rem] flex-col items-center gap-2 text-center text-small text-ink-3" aria-live="polite">
        {status ? (
          <p role="status" className="flex items-center gap-2.5 text-ink-2">
            <Spinner size={14} />
            <span>{status}</span>
          </p>
        ) : (
          caption && <p>{caption}</p>
        )}
        {error && (
          <div role="alert" className="flex flex-col items-center gap-2">
            <p className="text-danger">{error.message}</p>
            {error.onRetry && (
              <Button variant="secondary" size="sm" onClick={error.onRetry}>
                Try again
              </Button>
            )}
          </div>
        )}
        {note && <p className="text-ink-2">{note}</p>}
        {actions && <div className="mt-1 flex flex-wrap justify-center gap-2">{actions}</div>}
      </div>

      {tt && expandable && (
        <PortraitFullscreen
          open={full}
          onClose={(a) => {
            setFull(false);
            // Come back facing the way you left it.
            inline.current?.turnTo(a, { instant: true });
          }}
          frames={tt.frames}
          pending={tt.pending}
          onRest={tt.onRest}
          onZoom={tt.onZoom}
          sharpening={tt.sharpening}
          label={tt.label}
          startAngle={angle}
          title={fittingTitle}
          actions={fittingActions?.(() => setFull(false))}
        />
      )}
    </div>
  );
}
