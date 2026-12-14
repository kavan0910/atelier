"use client";
import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";

/**
 * ProgressStrip: the look progress strip ("01 Office ─── 02 03 04 05 06"). One segment per look; the current one
 * is wide, carries its name and an ink rule. Each segment is a 44px button when `onSelect` is given.
 *
 *   <ProgressStrip count={looks.length} index={i} labels={looks.map((l) => l.name)} onSelect={setI} />
 *
 * Numbers are two-digit mono. `label` names the group for screen readers (default "Looks").
 */
export function ProgressStrip({
  count,
  index,
  labels,
  onSelect,
  label = "Looks",
  className,
}: {
  count: number;
  index: number;
  labels?: ReactNode[];
  onSelect?: (i: number) => void;
  label?: string;
  className?: string;
}) {
  return (
    <ol aria-label={label} className={cn("flex w-full items-stretch gap-2", className)}>
      {Array.from({ length: count }, (_, i) => {
        const on = i === index;
        const num = String(i + 1).padStart(2, "0");
        const inner = (
          <>
            <span className={cn("block h-px w-full transition-colors duration-[var(--dur-quick)]", on ? "bg-ink" : i < index ? "bg-ink-3" : "bg-line-strong")} />
            <span className="mt-2 flex items-baseline gap-2 whitespace-nowrap">
              <span className={cn("mono text-[11px]", on ? "text-ink" : "text-ink-3")}>{num}</span>
              {on && labels?.[i] != null && <span className="hud truncate text-ink">{labels[i]}</span>}
            </span>
          </>
        );
        return (
          <li key={i} className={cn("min-w-0", on ? "flex-[4]" : "flex-1")}>
            {onSelect ? (
              <button
                type="button"
                onClick={() => onSelect(i)}
                aria-current={on ? "step" : undefined}
                aria-label={`${typeof labels?.[i] === "string" ? labels[i] : `Look ${i + 1}`}, ${i + 1} of ${count}`}
                className="block min-h-11 w-full overflow-hidden pt-3 text-left outline-offset-2"
              >
                {inner}
              </button>
            ) : (
              <div aria-current={on ? "step" : undefined} className="min-h-11 overflow-hidden pt-3">
                {inner}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
