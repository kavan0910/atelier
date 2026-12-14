"use client";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { cn, relativeUnless } from "@/components/ui/cn";
import { CloseIcon } from "@/components/room/icons";
import { useReducedMotion } from "@/components/shell/motion-prefs";
import { SPRINGS, spring, type Spring } from "@/components/room/spring";

const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** A rectangle inside the image, in fractions of its box (0–1). */
export type FocusRect = { x: number; y: number; w: number; h: number };

/** Camera for a focus rect: scale and translate (fractions of the box) that centre it without showing an edge. */
export function cameraFor(f: FocusRect | null, maxScale = 3): { s: number; tx: number; ty: number } {
  if (!f) return { s: 1, tx: 0, ty: 0 };
  const s = Math.min(maxScale, Math.max(1, 0.82 / Math.max(f.w, f.h)));
  const lim = (s - 1) / 2;
  const cx = f.x + f.w / 2;
  const cy = f.y + f.h / 2;
  const clamp = (v: number) => Math.max(-lim, Math.min(lim, v));
  return { s, tx: clamp(-(cx - 0.5) * s), ty: clamp(-(cy - 0.5) * s) };
}

/**
 * PushIn: a camera push-in to a rect within an image, the way a tap on a pin zooms the runway to that garment.
 * The content scales and pans on critically damped springs, so a new focus mid-flight re-targets from where the
 * camera is. Tap the stage (not a control) or press Esc to back out; a "Zoom out" button appears while pushed in.
 *
 *   const [focus, setFocus] = useState<FocusRect | null>(null);
 *   <PushIn focus={focus} onExit={() => setFocus(null)} className="aspect-[3/4]">
 *     <img src={look} alt="" className="size-full object-contain" />
 *     <Pin n={1} label="Crew" x={50} y={34} onClick={() => setFocus({ x: .3, y: .2, w: .4, h: .3 })} />
 *   </PushIn>
 *
 * Children are laid out in the un-zoomed box (absolute children use % of it). Pins inside counter-scale so they
 * stay 24px (they read `--push-scale`). Reduced motion: the camera cuts with a short crossfade.
 */
export function PushIn({
  focus,
  onExit,
  maxScale = 3,
  exitLabel = "Zoom out",
  children,
  className,
}: {
  focus: FocusRect | null;
  onExit: () => void;
  maxScale?: number;
  exitLabel?: string;
  children: ReactNode;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const cam = useRef<HTMLDivElement>(null);
  const springs = useRef<{ s: Spring; x: Spring; y: Spring } | null>(null);
  const now = useRef({ s: 1, tx: 0, ty: 0 });

  useIso(() => {
    const apply = () => {
      const el = cam.current;
      if (!el) return;
      const { s, tx, ty } = now.current;
      el.style.transform = `translate3d(${(tx * 100).toFixed(3)}%, ${(ty * 100).toFixed(3)}%, 0) scale(${s.toFixed(4)})`;
      el.style.setProperty("--push-scale", s.toFixed(4));
    };
    const mk = (k: "s" | "tx" | "ty") =>
      spring(now.current[k], SPRINGS.camera, (v) => {
        now.current[k] = v;
        apply();
      });
    springs.current = { s: mk("s"), x: mk("tx"), y: mk("ty") };
    apply();
    return () => {
      springs.current?.s.stop();
      springs.current?.x.stop();
      springs.current?.y.stop();
    };
  }, []);

  const key = focus ? `${focus.x},${focus.y},${focus.w},${focus.h}` : "";
  useEffect(() => {
    const sp = springs.current;
    if (!sp) return;
    const t = cameraFor(focus, maxScale);
    if (reduced) {
      sp.s.set(t.s);
      sp.x.set(t.tx);
      sp.y.set(t.ty);
      box.current?.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 180, easing: "ease-out" });
      return;
    }
    sp.s.to(t.s);
    sp.x.to(t.tx);
    sp.y.to(t.ty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, maxScale, reduced]);

  useEffect(() => {
    if (!focus) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onExit();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focus, onExit]);

  return (
    <div
      ref={box}
      className={cn(relativeUnless(className), "overflow-hidden", className)}
      onClick={(e) => {
        if (!focus) return;
        if ((e.target as Element).closest("a, button, input, select, textarea, [role=button]")) return;
        onExit();
      }}
    >
      <div ref={cam} className="absolute inset-0 origin-center [--push-scale:1]" style={{ willChange: "transform" }}>
        {children}
      </div>
      {focus && (
        <button
          type="button"
          onClick={onExit}
          aria-label={exitLabel}
          className="absolute right-3 top-3 z-[4] grid size-11 place-items-center rounded-full border border-line-strong bg-surface/70 text-ink backdrop-blur-md transition-transform duration-[var(--dur-press)] active:scale-95"
        >
          <CloseIcon size={18} />
        </button>
      )}
    </div>
  );
}
