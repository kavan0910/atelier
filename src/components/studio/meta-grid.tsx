import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";

export type MetaRow = { label: ReactNode; value: ReactNode; /** Optional word for a status (never colour alone). */ note?: ReactNode };

/**
 * MetaGrid: mono label/value rows for the facts about a piece: fabric, care, wears, cost per wear, last worn.
 * A <dl>; labels are HUD (mono, uppercase), values are mono figures or short text. Hairlines between rows.
 *
 *   <MetaGrid rows={[
 *     { label: "Fabric", value: "Wool 80%, cashmere 20%" },
 *     { label: "Wears", value: "14" },
 *     { label: "Cost per wear", value: "$12.80" },
 *   ]} columns={2} />
 */
export function MetaGrid({ rows, columns = 1, className }: { rows: MetaRow[]; columns?: 1 | 2; className?: string }) {
  return (
    <dl className={cn("grid border-t border-line", columns === 2 && "sm:grid-cols-2 sm:gap-x-8", className)}>
      {rows.map((r, i) => (
        <div key={i} className="flex min-h-11 items-baseline justify-between gap-4 border-b border-line py-2.5">
          <dt className="hud shrink-0">{r.label}</dt>
          <dd className="mono m-0 min-w-0 text-right text-[13px] text-ink">
            {r.value}
            {r.note && <span className="ml-2 text-ink-3">{r.note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
