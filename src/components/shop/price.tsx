import { formatMoney } from "@/lib/money/currency";
import { cn } from "@/components/ui";

/**
 * A price in mono, the way a store prints it: the selling price, the old price struck through, and the drop in
 * words ("down 17%" for a tracked drop, "40% off" for a store's own discount). Never colour alone.
 *
 *   <PriceLine price={29.9} was={49.9} pct={40} pctWord="off" currency="CAD" />
 */
export function PriceLine({
  price,
  was,
  pct,
  pctWord = "down",
  currency,
  note,
  size = "md",
  className,
}: {
  price: number | null;
  was?: number | null;
  pct?: number | null;
  /** "down" prints "down 17%", "off" prints "40% off". */
  pctWord?: "down" | "off";
  currency: string;
  /** Short mono note after the price, e.g. "Not verified". */
  note?: string;
  size?: "md" | "lg";
  className?: string;
}) {
  const big = size === "lg";
  if (price == null) {
    return <p className={cn("mono m-0 text-ink-2", big ? "text-[20px]" : "text-[13px]", className)}>Price not listed</p>;
  }
  const showWas = was != null && was > price;
  const pctText = pct != null && pct >= 1 ? (pctWord === "off" ? `${Math.round(pct)}% off` : `down ${Math.round(pct)}%`) : null;
  return (
    <p className={cn("mono m-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5", className)}>
      <span className={cn("text-ink", big ? "text-[28px] font-medium leading-none tracking-[-0.01em] md:text-[32px]" : "text-[14px] font-medium")}>{formatMoney(price, currency)}</span>
      {showWas && (
        <span className={cn("text-ink-3 line-through decoration-1", big ? "text-[16px]" : "text-[12px]")}>
          <span className="sr-only">was </span>
          {formatMoney(was!, currency)}
        </span>
      )}
      {showWas && pctText && <span className={cn("text-ink", big ? "text-[14px]" : "text-[12px]")}>{pctText}</span>}
      {note && <span className={cn("text-ink-3", big ? "text-[13px]" : "text-[11px]")}>{note}</span>}
    </p>
  );
}
