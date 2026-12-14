import type { MeasureKey } from "@/components/me/measurements";
import { MEASURE_FIELDS } from "@/components/me/measurements";
import { cn } from "@/components/ui/cn";
import { CropCorners, HudLabel } from "@/components/studio";
import { MEASURE_VIEW, MeasureFigure } from "./measure-figure";

/** The measuring guide: one neutral reference figure on the studio sweep, the ink tape at the landmark for each measurement. */

/** Instructions shown beside the figure. Kept here so the copy matches the drawing exactly. */
const HOW: Record<MeasureKey, string> = {
  heightCm: "Stand barefoot against a wall, heels together, looking straight ahead. Rest a book flat on your head, mark the wall under it, then measure from the floor to the mark.",
  weightKg: "Barefoot, in the morning before breakfast, on a scale on a hard, flat floor.",
  chestCm: "Arms relaxed. Pass the tape under your arms, around the fullest part of the chest, level across your back. Breathe out normally.",
  waistCm: "Around your natural waist, the narrowest point, about 2 to 3 cm above the navel. Stand relaxed and don't pull in.",
  hipsCm: "Feet together. Around the widest part of your hips and seat, with the tape level all the way round.",
  shoulderCm: "Across the back, from one shoulder point to the other. The shoulder point is where the bone ends at the top of the arm.",
  inseamCm: "Barefoot, feet slightly apart. From the crotch straight down the inside of the leg to the floor.",
  armCm: "Arm relaxed at your side, elbow slightly bent. From the shoulder point, over the elbow, down to the wrist bone.",
  neckCm: "Around the base of the neck at Adam's apple level, where a shirt collar sits. Keep one finger under the tape.",
  thighCm: "Weight on both feet. Around the fullest part of one upper thigh, just below the crotch.",
};

export function MeasureDiagram({ field, className }: { field: MeasureKey; className?: string }) {
  return <MeasureFigure field={field} className={className} />;
}

export function MeasureGuide({ active, className }: { active: MeasureKey; className?: string }) {
  const i = Math.max(0, MEASURE_FIELDS.findIndex((x) => x.key === active));
  const f = MEASURE_FIELDS[i];
  return (
    <aside className={cn("grid grid-cols-[auto_minmax(0,1fr)] gap-5", className)}>
      <figure className="studio-stage relative m-0 shrink-0 rounded-panel px-4 pt-8 pb-3">
        <CropCorners inset={6} size={8} />
        <MeasureDiagram field={f.key} className="h-52 w-[111px] lg:h-80 lg:w-[171px]" />
        <figcaption className="hud mt-1 text-center">{MEASURE_VIEW[f.key] === "back" ? "Back view" : "Front view"}</figcaption>
      </figure>
      <div className="min-w-0 self-center" aria-live="polite">
        <p className="flex items-baseline gap-2">
          <HudLabel>How to measure</HudLabel>
          <span className="mono text-[11px] text-ink-3">
            {String(i + 1).padStart(2, "0")}/{String(MEASURE_FIELDS.length).padStart(2, "0")}
          </span>
        </p>
        <p className="display mt-2 text-heading text-ink">{f.label}</p>
        <p className="mt-2 text-small text-ink-2">{HOW[f.key]}</p>
        {f.kind === "length" && <p className="mt-3 text-[13px] leading-snug text-ink-3">Use a soft tape, snug but not tight, over thin clothing or none.</p>}
      </div>
    </aside>
  );
}

/** Small grid of all diagrams (used as a cheat-sheet). */
export function MeasureCheatSheet() {
  return (
    <div className="grid grid-cols-5 gap-2">
      {MEASURE_FIELDS.map((f) => (
        <figure key={f.key} className="text-center">
          <MeasureDiagram field={f.key} className="mx-auto h-24 w-[51px]" />
          <figcaption className="mt-1 text-[12px] text-ink-3">{f.label}</figcaption>
        </figure>
      ))}
    </div>
  );
}
