import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";

/**
 * @deprecated Prices are plain mono figures in the studio (MetaGrid / PinRow `detail`). Kept with the same props.
 *
 * Ticket: a price as a mono figure with a HUD label. A deal shows the old price struck through beside the new
 * one; `note` is the words for the change ("Down 18%"). Give it a `key` that changes with the price to replay the
 * short rise-in.
 *
 *   <Ticket price="$89" label="Hold" />
 *   <Ticket price="$139" was="$169" label="Deal" note="Down 18%" />
 */
export function Ticket({
  price,
  was,
  label,
  note,
  size = "md",
  className,
}: {
  price: ReactNode;
  was?: ReactNode;
  label?: ReactNode;
  note?: ReactNode;
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <span className={cn("inline-flex flex-col items-start", className)}>
      {was != null && (
        <span className="sr-only">
          {label ? <>{label}: </> : null}was {was}, now {price}
          {note ? <>, {note}</> : null}
        </span>
      )}
      <span aria-hidden={was != null || undefined} className="inline-flex flex-col items-start">
        {label && <span className="hud">{label}</span>}
        <span className="flex items-baseline gap-2">
          <span className={cn("ticket-stamp mono font-medium text-ink", size === "sm" ? "text-[15px]" : "text-[20px] leading-tight")}>{price}</span>
          {was != null && <span className={cn("mono text-ink-3 line-through decoration-1", size === "sm" ? "text-[12px]" : "text-[13px]")}>{was}</span>}
        </span>
        {note && <span className="mt-0.5 whitespace-nowrap text-[12px] font-medium text-ink-2">{note}</span>}
      </span>
    </span>
  );
}
