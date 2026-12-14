"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { SPRINGS, spring, type Spring } from "@/components/room/spring";

const GRAB = 28; // px either side of the handle that count as "grabbing the handle"

/**
 * Before/after wipe inside the studio frame: a white hairline with a square pin-style handle. `after` is the full layer; `before` is clipped from the left up to the handle.
 * - Grab the handle and it stays exactly under your finger (keeps the grab offset), tracking 1:1.
 * - Press anywhere else and the handle springs to that point, then tracks 1:1 from there (interruptible).
 * - Keyboard: the visually hidden range input (arrow keys).
 * Writes go straight to the DOM, so dragging never waits for a React render.
 */
export function CompareSlider({ before, after, beforeLabel, afterLabel = "On you", initial = 50 }: { before: ReactNode; after: ReactNode; beforeLabel: string; afterLabel?: string; initial?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const clip = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLSpanElement>(null);
  const bLabel = useRef<HTMLSpanElement>(null);
  const aLabel = useRef<HTMLSpanElement>(null);
  const range = useRef<HTMLInputElement>(null);
  const s = useRef<Spring | null>(null);
  const drag = useRef<{ id: number; offset: number } | null>(null);

  useEffect(() => {
    const apply = (p: number) => {
      const v = Math.min(100, Math.max(0, p));
      if (clip.current) clip.current.style.clipPath = `inset(0 ${100 - v}% 0 0)`;
      if (line.current) line.current.style.left = `${v}%`;
      if (bLabel.current) bLabel.current.style.opacity = v > 14 ? "1" : "0";
      if (aLabel.current) aLabel.current.style.opacity = v < 86 ? "1" : "0";
      if (range.current) range.current.value = String(Math.round(v));
    };
    s.current = spring(initial, SPRINGS.ui, apply);
    apply(initial);
    return () => s.current?.stop();
  }, [initial]);

  const pct = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || r.width === 0) return null;
    return { p: ((clientX - r.left) / r.width) * 100, w: r.width };
  };
  const setGrabbed = (on: boolean) => {
    if (knob.current) knob.current.dataset.grabbed = on ? "true" : "false";
  };

  return (
    <div
      ref={box}
      className="group/cmp relative h-full w-full cursor-ew-resize touch-pan-y select-none overflow-hidden"
      onPointerDown={(e) => {
        const at = pct(e.clientX);
        if (!at || !s.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const current = s.current.value;
        const onHandle = (Math.abs(at.p - current) / 100) * at.w <= GRAB;
        drag.current = { id: e.pointerId, offset: onHandle ? current - at.p : 0 };
        setGrabbed(true);
        if (onHandle) s.current.set(current);
        else s.current.to(Math.min(100, Math.max(0, at.p)));
      }}
      onPointerMove={(e) => {
        if (!drag.current || drag.current.id !== e.pointerId || !s.current) return;
        const at = pct(e.clientX);
        if (at) s.current.set(Math.min(100, Math.max(0, at.p + drag.current.offset)));
      }}
      onPointerUp={() => {
        drag.current = null;
        setGrabbed(false);
      }}
      onPointerCancel={() => {
        drag.current = null;
        setGrabbed(false);
      }}
    >
      <div className="absolute inset-0">{after}</div>
      <div ref={clip} className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - initial}% 0 0)` }}>
        {before}
      </div>

      <span ref={bLabel} className="hud pointer-events-none absolute bottom-4 left-4 z-[2] rounded-pin bg-canvas/85 px-1.5 py-0.5 !text-ink transition-opacity duration-150">
        {beforeLabel}
      </span>
      <span ref={aLabel} className="hud pointer-events-none absolute right-4 bottom-4 z-[2] rounded-pin bg-canvas/85 px-1.5 py-0.5 !text-ink transition-opacity duration-150">
        {afterLabel}
      </span>

      <div ref={line} aria-hidden className="pointer-events-none absolute inset-y-0 z-[2] w-px -translate-x-1/2 bg-white shadow-[0_0_0_0.5px_rgb(0_0_0/0.35)]" style={{ left: `${initial}%` }}>
        <span
          ref={knob}
          data-grabbed="false"
          className="absolute top-1/2 left-1/2 grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-control bg-pin text-on-pin shadow-1 transition-[transform,background-color,color] duration-[var(--dur-press)] ease-[var(--ease)] data-[grabbed=true]:scale-90 data-[grabbed=true]:bg-on-pin data-[grabbed=true]:text-pin group-has-[input:focus-visible]/cmp:outline-2 group-has-[input:focus-visible]/cmp:outline-offset-2 group-has-[input:focus-visible]/cmp:outline-white group-has-[input:focus-visible]/cmp:outline"
        >
          <svg width="18" height="10" viewBox="0 0 18 10" aria-hidden>
            <path d="M5 1L1 5l4 4M13 1l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </div>

      <input
        ref={range}
        type="range"
        min={0}
        max={100}
        defaultValue={initial}
        onChange={(e) => s.current?.set(Number(e.target.value))}
        aria-label={`Compare ${beforeLabel.toLowerCase()} and ${afterLabel.toLowerCase()}`}
        className="sr-only"
      />
    </div>
  );
}
