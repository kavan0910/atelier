import { cn } from "@/components/ui/cn";

/** One continuous outline: shoulders, arms held slightly away, legs, feet. Drawn on a 120 by 300 grid. */
const BODY =
  "M54 58 C46 60 38 62 35 68 C31 90 29 112 27 134 C26 142 27 150 29 154 C31 156 33 154 33 150 C34 136 37 112 40 92 " +
  "C41 110 42 126 41 140 C40 150 40 158 41 166 C42 200 43 236 44 270 L44 284 C44 288 40 290 37 292 L52 292 C52 288 52 284 52 280 " +
  "C53 240 55 200 58 172 Q60 168 62 172 C65 200 67 240 68 280 C68 284 68 288 68 292 L83 292 C80 290 76 288 76 284 L76 270 " +
  "C77 236 78 200 79 166 C80 158 80 150 79 140 C78 126 79 110 80 92 C83 112 86 136 87 150 C87 154 89 156 91 154 " +
  "C93 150 94 142 93 134 C91 112 89 90 85 68 C82 62 74 60 66 58";

/**
 * The stand-in for you before there is a photo: a quiet, line-drawn neutral figure standing in the mirror, under the
 * light, with a pool on the floor. Drawn once on mount (stroke draw-on); still under reduced motion.
 */
export function LineFigure({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 300" aria-hidden className={cn("text-ink", className)} fill="none">
      <ellipse cx="60" cy="293" rx="34" ry="5" fill="currentColor" opacity="0.05" />
      <g stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" opacity="0.42" className="portrait-line-draw">
        <ellipse cx="60" cy="34" rx="12.5" ry="15.5" pathLength={1} />
        <path d="M54.5 48.5 L54 58 M65.5 48.5 L66 58" pathLength={1} />
        <path d={BODY} pathLength={1} />
      </g>
    </svg>
  );
}
