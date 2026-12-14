import type { BudgetMeter as Meter } from "@/lib/money/budget-core";
import { formatMoney } from "@/lib/money/currency";
import { cn } from "@/components/ui";

const LABEL: Record<string, string> = { CAD: "Monthly budget", INR: "INR budget" };

/**
 * One monthly budget as plain figures: what is left in large mono, a thin meter, and the numbers written out
 * ("$300 spent of $500"). Near the limit and over it say so in words as well as colour.
 */
export function BudgetMeter({ meter, label, className }: { meter: Meter; label?: string; className?: string }) {
  const { currency, budget, spent, remaining, ratio, over, count } = meter;
  const pct = ratio == null ? 0 : Math.min(1, ratio);
  const pieces = `${count} ${count === 1 ? "piece" : "pieces"} bought`;
  const near = !over && pct > 0.85;
  return (
    <div className={cn("min-w-0", className)}>
      <p className="hud m-0">{label ?? LABEL[currency] ?? `${currency} budget`}</p>
      {budget == null ? (
        <>
          <p className="mono m-0 mt-2 flex items-baseline gap-2 text-ink">
            <span className="text-[28px] font-medium leading-none tracking-[-0.01em]">{formatMoney(spent, currency)}</span>
            <span className="text-[13px] text-ink-2">spent</span>
          </p>
          <span aria-hidden className="mt-3 block h-px w-full bg-line-strong" />
          <p className="mono m-0 mt-2 text-[12px] text-ink-3">No budget set. {pieces} this month.</p>
        </>
      ) : (
        <>
          <p className="mono m-0 mt-2 flex items-baseline gap-2 text-ink">
            <span className={cn("text-[28px] font-medium leading-none tracking-[-0.01em]", over && "text-danger")}>{formatMoney(Math.abs(remaining ?? 0), currency)}</span>
            <span className={cn("text-[13px]", over ? "text-danger" : "text-ink-2")}>{over ? "over" : "left"}</span>
          </p>
          <div
            className="relative mt-3 h-[2px] w-full bg-line-strong"
            role="meter"
            aria-label={`${currency} budget used`}
            aria-valuemin={0}
            aria-valuemax={budget}
            aria-valuenow={Math.min(spent, budget)}
            aria-valuetext={`${formatMoney(spent, currency)} of ${formatMoney(budget, currency)}`}
          >
            <div
              className={cn("absolute inset-y-0 left-0 transition-[width] duration-700 ease-[var(--ease)]", over ? "bg-danger" : near ? "bg-warn" : "bg-ink")}
              style={{ width: `${Math.max(pct * 100, spent > 0 ? 2 : 0)}%` }}
            />
          </div>
          <p className="mono m-0 mt-2 text-[12px] text-ink-3">
            {formatMoney(spent, currency)} spent of {formatMoney(budget, currency)}. {pieces}.
            {near && <span className="text-warn"> Nearly used up.</span>}
            {over && <span className="text-danger"> Over budget.</span>}
          </p>
        </>
      )}
    </div>
  );
}
