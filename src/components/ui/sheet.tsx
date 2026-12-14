"use client";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLenis } from "@/components/shell/smooth-scroll";
import { CloseIcon } from "@/components/room/icons";
import { SPRINGS, project, rubberband, spring, velocityTracker, type Spring } from "@/components/room/spring";
import { cn } from "./cn";

/**
 * <Sheet open={open} onClose={() => setOpen(false)} title="Filter" description="…">…</Sheet>
 * A panel pulled over the studio. Phones: slides up from the bottom; drag the handle or header down to
 * dismiss (tracks 1:1, projects the flick's momentum, rubber-bands upward, hands the finger's velocity to the
 * settle spring). md+: slides in from the right edge and leaves the same way.
 * Closes on Escape and scrim click. Closed sheets are `inert` and aria-hidden.
 * `side` is accepted for compatibility ("bottom" | "right"); both render bottom on phones, right on md+.
 */
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  side?: "bottom" | "right";
  children?: ReactNode;
  className?: string;
}) {
  const lenis = useLenis();
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();
  const [mounted, setMounted] = useState(false);
  const drag = useRef<{ start: number; tracker: ReturnType<typeof velocityTracker>; spring: Spring | null } | null>(null);
  const settle = useRef<Spring | null>(null);

  // Portal target only exists on the client.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    lenis?.stop();
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    const returnFocus = document.activeElement as HTMLElement | null;
    panel.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      lenis?.start();
      document.documentElement.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
      returnFocus?.focus?.({ preventScroll: true });
    };
  }, [open, lenis, onClose]);

  const setY = useCallback((y: number | null) => {
    const el = panel.current;
    if (!el) return;
    if (y === null) {
      el.style.transform = "";
      el.style.transition = "";
    } else {
      el.style.transition = "none";
      el.style.transform = `translateY(${y}px)`;
    }
  }, []);

  // Drag to dismiss (phones only; the handle is hidden on md+).
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || window.matchMedia("(min-width: 768px)").matches) return;
    if ((e.target as Element).closest("button, a, input, select, textarea")) return;
    const el = panel.current;
    if (!el) return;
    // Interrupt any settle in flight and start from where the sheet is right now.
    const current = settle.current?.value ?? 0;
    settle.current?.stop();
    settle.current = null;
    const tracker = velocityTracker();
    tracker.add(e.clientY);
    drag.current = { start: e.clientY - current, tracker, spring: null };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setY(current);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const el = panel.current;
    if (!d || !el) return;
    d.tracker.add(e.clientY);
    const raw = e.clientY - d.start;
    setY(raw < 0 ? rubberband(raw, el.offsetHeight) : raw);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    const el = panel.current;
    drag.current = null;
    if (!d || !el) return;
    const raw = e.clientY - d.start;
    const y = raw < 0 ? rubberband(raw, el.offsetHeight) : raw;
    const v = d.tracker.get();
    const h = el.offsetHeight;
    const dismiss = y + project(v, 0.99) > h * 0.4;
    const s = spring(y, SPRINGS.sheet, (x) => (el.style.transform = `translateY(${x}px)`));
    settle.current = s;
    if (dismiss) {
      onClose();
      s.to(h + 24, { velocity: Math.max(v, 0), config: { damping: 1 }, onRest: () => ((settle.current = null), setY(null)) });
    } else {
      s.to(0, { velocity: v, onRest: () => ((settle.current = null), setY(null)) });
    }
  };

  if (!mounted) return null;
  return createPortal(
    <div className={cn("fixed inset-0 z-[80]", !open && "pointer-events-none")} aria-hidden={!open} inert={!open}>
      {/* Dim to focus: the sheet is a modal task. */}
      <div onClick={onClose} className={cn("absolute inset-0 bg-scrim transition-opacity duration-300", open ? "opacity-100" : "opacity-0")} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className={cn(
          "absolute flex max-h-[88dvh] flex-col border-line-strong bg-surface text-ink shadow-[var(--shadow-3)] outline-none",
          "transition-[transform,visibility] duration-[420ms] ease-[var(--ease)]",
          !open && "invisible",
          "inset-x-0 bottom-0 rounded-t-[16px] border-t pb-[env(safe-area-inset-bottom)]",
          open ? "translate-y-0" : "translate-y-[105%]",
          "md:inset-y-0 md:left-auto md:right-0 md:max-h-none md:w-[min(460px,92vw)] md:rounded-none md:border-l md:border-t-0 md:pb-0",
          open ? "md:translate-x-0" : "md:translate-x-[105%] md:translate-y-0",
          className,
        )}
      >
        <div className="touch-none select-none" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
          <div className="flex cursor-grab justify-center pb-1 pt-2.5 md:hidden" aria-hidden>
            <span className="h-1 w-10 rounded-full bg-ink-3/60" />
          </div>
          {(title || description) && (
            <header className="flex items-start justify-between gap-4 px-5 pb-3 pt-2 md:px-6 md:pt-6">
              <div className="min-w-0">
                {title && (
                  <h2 id={titleId} className="display text-heading text-ink">
                    {title}
                  </h2>
                )}
                {description && (
                  <p id={descId} className="mt-1 text-small text-ink-2">
                    {description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="-mr-1.5 grid size-11 shrink-0 place-items-center rounded-control text-ink-2 transition-[background-color,color,transform] duration-[var(--dur-quick)] hover:bg-surface-2 hover:text-ink active:scale-95"
              >
                <CloseIcon size={20} />
              </button>
            </header>
          )}
        </div>
        {/* overflow-x-hidden: wide content (an orbit ring, a strip) must never pan the whole sheet sideways on touch. */}
        <div className="overflow-x-hidden overflow-y-auto overscroll-contain px-5 pb-6 md:px-6" data-lenis-prevent>
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
