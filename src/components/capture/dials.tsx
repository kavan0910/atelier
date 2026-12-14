"use client";
/**
 * The two progress dials. Face: a ring of ticks around the face circle (as in Face ID); each head-turn target owns
 * an arc, turning right fills the right side downward, turning left the left side. Body: a top-down dial under
 * the person; each 45° sector fills as they turn through it, and a small figure shows where they face now.
 * Status is never colour alone: filled arcs get a solid tick and the count is spoken in the live region.
 */
import { HITS_TO_FILL, type Tracker } from "./sectors";
import { cn } from "@/components/ui/cn";

/** Ring position (degrees clockwise from the top) for a head yaw: ±90 lands near the bottom, leaving a gap. */
export const ringAngle = (yaw: number) => Math.max(-162, Math.min(162, yaw * 1.8));
const TICKS = 72;
const HALF_ARC = 26;

export function FaceRing({ tracker, yaw, className }: { tracker: Tracker; yaw: number | null; className?: string }) {
  const here = yaw === null ? null : ringAngle(yaw);
  return (
    <svg viewBox="0 0 100 100" className={cn("pointer-events-none", className)} aria-hidden>
      {Array.from({ length: TICKS }, (_, i) => {
        const a = (i * 360) / TICKS - 180; // -180..175, 0 at the top
        const sector = tracker.sectors.find((s) => Math.abs(a - ringAngle(s.target)) <= HALF_ARC);
        if (!sector) return null;
        // Ticks fill from the arc's inner end outward as hits come in.
        const start = ringAngle(sector.target) - HALF_ARC;
        const along = (a - start) / (HALF_ARC * 2);
        const progress = sector.filled ? 1 : sector.hits / HITS_TO_FILL[tracker.kind];
        const lit = sector.filled || along < progress;
        const near = here !== null && Math.abs(a - here) <= 5;
        const rad = (a * Math.PI) / 180;
        const r0 = 44;
        const r1 = sector.filled ? 49.5 : near ? 49 : 47.5;
        return (
          <line
            key={i}
            x1={50 + r0 * Math.sin(rad)}
            y1={50 - r0 * Math.cos(rad)}
            x2={50 + r1 * Math.sin(rad)}
            y2={50 - r1 * Math.cos(rad)}
            strokeWidth={sector.filled ? 1.2 : 0.8}
            strokeLinecap="butt"
            className={cn(
              "transition-[stroke,stroke-opacity] duration-200 motion-reduce:transition-none",
              sector.filled ? "stroke-ok" : lit ? "stroke-ink" : near ? "stroke-ink" : "stroke-ink-3",
            )}
            strokeOpacity={sector.filled || lit || near ? 1 : sector.optional ? 0.35 : 0.6}
          />
        );
      })}
    </svg>
  );
}

const polar = (deg: number, r: number) => {
  const rad = (deg * Math.PI) / 180;
  return [50 + r * Math.sin(rad), 50 - r * Math.cos(rad)] as const;
};
function arc(from: number, to: number, r: number) {
  const [x0, y0] = polar(from, r);
  const [x1, y1] = polar(to, r);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export function BodyDial({ tracker, yaw, className }: { tracker: Tracker; yaw: number | null; className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={cn("pointer-events-none", className)} aria-hidden>
      {tracker.sectors.map((s) => {
        const progress = s.filled ? 1 : s.hits / HITS_TO_FILL[tracker.kind];
        return (
          <g key={s.target}>
            <path d={arc(s.target - 19, s.target + 19, 42)} fill="none" strokeWidth={4} strokeLinecap="butt" className="stroke-ink-3" strokeOpacity={0.35} />
            {progress > 0 && (
              <path
                d={arc(s.target - 19, s.target - 19 + 38 * Math.max(0.08, progress), 42)}
                fill="none"
                strokeWidth={4}
                className={cn("transition-[stroke] duration-200 motion-reduce:transition-none", s.filled ? "stroke-ok" : "stroke-ink")}
              />
            )}
            {s.filled && (
              <path
                d={(() => {
                  const [cx, cy] = polar(s.target, 34); // inside the arc, so the tick reads on its own
                  return `M${cx - 2} ${cy}l1.4 1.5 2.8-3`;
                })()}
                fill="none"
                strokeWidth={1.3}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="stroke-ok"
              />
            )}
          </g>
        );
      })}
      {/* The person from above: shoulders and head, nose pointing where they face. Clockwise = turning right. */}
      <g transform={`rotate(${yaw ?? 0} 50 50)`} className={cn(yaw === null && "opacity-40")}>
        <ellipse cx="50" cy="52" rx="15" ry="6" fill="none" strokeWidth={0.8} className="stroke-ink-2" />
        <circle cx="50" cy="51" r="6.5" fill="none" strokeWidth={0.8} className="stroke-ink" />
        <path d="M50 40.5l2.6 4.6h-5.2z" className="fill-ink" />
      </g>
    </svg>
  );
}
