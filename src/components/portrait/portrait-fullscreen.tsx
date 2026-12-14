"use client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CloseIcon, PlusIcon } from "@/components/room/icons";
import { CropCorners } from "@/components/studio/hud";
import { SPRINGS, project, spring, type Spring } from "@/components/room/spring";
import { useReducedMotion } from "@/components/shell/motion-prefs";
import { cn } from "@/components/ui/cn";
import { Spinner } from "@/components/ui/spinner";
import { ANGLES, ANGLE_LABEL, type Angle } from "@/lib/portrait/angles";
import type { Frames } from "./api";
import { Turntable, type TurntableHandle } from "./turntable";

export type PortraitFullscreenProps = {
  open: boolean;
  /** Called with the angle the portrait was resting on, so the mirror on the page can face the same way. */
  onClose: (angle: Angle) => void;
  frames: Frames;
  pending: readonly Angle[];
  onRest?: (a: Angle) => void;
  onZoom?: (a: Angle, level: number, max: number) => void;
  sharpening?: readonly Angle[];
  label: string;
  startAngle: Angle;
  /** Shown in the top bar, e.g. "Look 1, Safe". */
  title?: ReactNode;
  /** Extra controls in the top bar (e.g. Edit avatar). */
  actions?: ReactNode;
};

const FOCUSABLE = 'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Fitting mode: the portrait large over the dimmed studio, where zoom, pan and turn all work, with the rendered
 * angles along the bottom (tap one to turn to it; a missing one renders when you land on it). A modal dialog:
 * focus stays inside, Esc or Close leaves, and at 1x a pull down drags the whole view 1:1 and lets go past a
 * third of the screen (or on a downward flick). Always the light studio (renders have a light backdrop), in both themes.
 */
export function PortraitFullscreen({ open, onClose, frames, pending, onRest, onZoom, sharpening, label, startAngle, title, actions }: PortraitFullscreenProps) {
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(false);
  const [shown, setShown] = useState(open);
  const [rest, setRest] = useState<Angle>(startAngle);
  const panel = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const handle = useRef<TurntableHandle>(null);
  const titleId = useId();
  const restRef = useRef(rest);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    restRef.current = rest;
    onCloseRef.current = onClose;
  });
  // One spring drives the whole presentation: 0 = gone, 1 = open; `pull` is the 1:1 drag offset in px.
  const amount = useRef<Spring | null>(null);
  const pull = useRef<Spring | null>(null);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- the portal target only exists on the client
  useEffect(() => setMounted(true), []);

  const paint = () => {
    const a = amount.current?.value ?? 0;
    const y = pull.current?.value ?? 0;
    const h = typeof window === "undefined" ? 800 : window.innerHeight;
    const pulled = Math.max(0, y) / h;
    if (scrim.current) scrim.current.style.opacity = String(Math.max(0, Math.min(1, a * (1 - pulled * 1.4))));
    if (panel.current) {
      const sc = 0.94 + 0.06 * a - pulled * 0.08;
      panel.current.style.opacity = String(Math.max(0, Math.min(1, a)));
      panel.current.style.transform = `translate3d(0,${y + (1 - a) * 28}px,0) scale(${sc.toFixed(4)})`;
    }
  };

  // Open and close (interruptible: closing mid-open reverses from where it is).
  useEffect(() => {
    if (open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- keep the dialog mounted while it animates
      setShown(true);
      setRest(startAngle);
    }
  }, [open, startAngle]);

  useEffect(() => {
    if (!shown || !mounted) return;
    amount.current ??= spring(0, SPRINGS.ui, paint);
    pull.current ??= spring(0, SPRINGS.sheet, paint);
    const a = amount.current;
    if (open) {
      pull.current.set(0);
      if (reduced) a.set(1);
      else a.to(1, { config: { damping: 1, response: 0.38 } });
    } else if (reduced) {
      a.set(0);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reduced motion: unmount at once
      setShown(false);
    } else
      a.to(0, {
        config: { damping: 1, response: 0.3 },
        onRest: () => {
          pull.current?.set(0);
          setShown(false);
        },
      });
  }, [open, shown, mounted, reduced]);

  // While open: lock page scroll, focus the portrait, trap Tab, Esc closes, return focus on close.
  useEffect(() => {
    if (!open || !mounted || !shown) return;
    const returnFocus = document.activeElement as HTMLElement | null;
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    const id = requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>('[role="slider"]')?.focus({ preventScroll: true }));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current(restRef.current);
        return;
      }
      if (e.key !== "Tab" || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (!panel.current.contains(active)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(id);
      document.removeEventListener("keydown", onKey);
      document.documentElement.style.overflow = prev;
      returnFocus?.focus?.({ preventScroll: true });
    };
  }, [open, mounted, shown]);

  const dismiss = {
    move: (dy: number) => pull.current?.set(dy),
    end: (dy: number, vy: number) => {
      const h = window.innerHeight;
      if (dy + project(vy, 0.99) > h * 0.33) {
        // Leave the way the finger was going, carrying its speed.
        pull.current?.to(h, { velocity: Math.max(vy, 0), config: { damping: 1, response: 0.35 } });
        onCloseRef.current(restRef.current);
      } else pull.current?.to(0, { velocity: vy, config: SPRINGS.sheet });
    },
  };

  if (!mounted || !shown) return null;
  return createPortal(
    <div data-theme="light" className={cn("fixed inset-0 z-[90] text-ink", !open && "pointer-events-none")} data-portrait-fullscreen>
      {/* Dim to focus: the studio goes dark behind the frame. */}
      <div ref={scrim} className="absolute inset-0 bg-canvas/95 backdrop-blur-md" style={{ opacity: 0 }} onClick={() => onClose(rest)} aria-hidden />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="absolute inset-0 grid grid-rows-[auto_minmax(0,1fr)_auto] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-ink will-change-transform"
        style={{ opacity: 0 }}
      >
        <header className="flex items-center justify-between gap-3 px-4 pt-3 md:px-8 md:pt-5">
          <div className="min-w-0">
            <h2 id={titleId} className="display truncate text-heading">
              {title ?? "Fitting mode"}
            </h2>
            <p className="mt-0.5 text-small text-ink-3">
              <span className="md:hidden">Pinch to zoom. Pull down to close.</span>
              <span className="hidden md:inline">Scroll or pinch to zoom, drag to look around. Esc closes.</span>
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {actions}
            <button
              type="button"
              onClick={() => onClose(rest)}
              aria-label="Close fitting mode"
              className="grid size-11 place-items-center rounded-full border border-line-strong bg-surface/70 text-ink-2 transition-[background-color,color,transform] duration-150 ease-[var(--ease)] hover:bg-surface-2 hover:text-ink active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              <CloseIcon size={20} />
            </button>
          </div>
        </header>

        <div className="flex min-h-0 items-center justify-center px-3 py-3 md:py-5" style={{ containerType: "size" }}>
          {/* The studio frame: a light print with crop corners (this layer is always the light studio). */}
          <div className="relative aspect-[3/4] w-[min(100cqw,75cqh)] overflow-hidden rounded-[4px] bg-canvas shadow-2">
            <Turntable
              variant="full"
              handleRef={handle}
              frames={frames}
              pending={pending}
              onZoom={onZoom}
              sharpening={sharpening}
              label={label}
              startAngle={startAngle}
              dismiss={dismiss}
              onRest={(a) => {
                setRest(a);
                onRest?.(a);
              }}
            />
            <CropCorners inset={10} size={12} className="z-[5]" />
          </div>
        </div>

        <nav aria-label="Angles" className="flex justify-center px-3 pb-4 md:pb-6">
          <ul className="flex max-w-full gap-2 overflow-x-auto px-1 py-1">
            {ANGLES.map((a) => {
              const src = frames[a];
              const busy = pending.includes(a);
              const current = rest === a;
              return (
                <li key={a}>
                  <button
                    type="button"
                    onClick={() => handle.current?.turnTo(a)}
                    aria-label={`${ANGLE_LABEL[a]}${src ? "" : busy ? ", rendering" : ", not rendered yet. Turn to it to render"}`}
                    aria-current={current ? "true" : undefined}
                    className={cn(
                      "relative block h-[3.75rem] w-[2.8rem] overflow-hidden rounded-[4px] border bg-surface transition-[border-color,transform,opacity] duration-150 ease-[var(--ease)] active:scale-95",
                      "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
                      current ? "border-ink" : "border-line-strong hover:border-ink-3",
                    )}
                  >
                    {src ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={src} alt="" draggable={false} className={cn("size-full object-cover", !current && "opacity-75")} />
                    ) : (
                      <span className="absolute inset-0 grid place-items-center text-ink-3" aria-hidden>
                        {busy ? <Spinner size={14} /> : <PlusIcon size={16} />}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </div>,
    document.body,
  );
}
