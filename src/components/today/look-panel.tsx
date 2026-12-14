"use client";
import type { ReactNode } from "react";
import type { LookDTO } from "@/lib/stylist/dto";
import { HudLabel, PinList, PinRow } from "@/components/studio";
import { CheckIcon, ThumbsDownIcon, ThumbsUpIcon } from "@/components/room/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import type { Placed } from "./look-figure";
import type { FeedbackKind } from "./api";

/** The three looks are a real sequence (1 to 3), so they carry numbers. */
export const TIER_META = {
  safe: { n: 1, label: "Safe" },
  elevated: { n: 2, label: "Elevated" },
  wildcard: { n: 3, label: "Wildcard" },
} as const;

const iconBtn = cn(
  "grid size-12 shrink-0 place-items-center rounded-control border transition-[background-color,color,border-color,transform] duration-[var(--dur-quick)] ease-[var(--ease)]",
  "active:scale-[0.94] active:duration-75 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-ink",
);

/** "Grey, merino knit": the garment's colours and what it is, for the row's meta line. */
function metaOf(p: Placed): string {
  const colours = p.item.colors
    .slice(0, 2)
    .map((c) => c.name)
    .filter(Boolean)
    .join(" and ");
  return [colours, p.item.category].filter(Boolean).join(", ");
}

/**
 * "In this look": the centred look's pieces as numbered rows (the same numbers as the pins on the stage), why the
 * stylist chose it, and the look's actions. A row pushes the camera in to its piece, like its pin.
 */
export function LookPanel({
  look,
  placed,
  pin,
  onPin,
  given,
  busy,
  onFeedback,
  extra,
  notice,
  className,
}: {
  look: LookDTO;
  placed: Placed[];
  pin: number | null;
  onPin: (n: number | null) => void;
  given?: FeedbackKind;
  busy?: boolean;
  onFeedback: (kind: FeedbackKind) => void;
  /** More actions in the footer (See it on me, Reshuffle). */
  extra?: ReactNode;
  /** Phones: the stage's one-line notice (no photo, no key, rendering) at the top of the sheet section. */
  notice?: ReactNode;
  className?: string;
}) {
  const meta = TIER_META[look.tier];
  const worn = given === "wore";
  return (
    <section aria-labelledby="in-look-h" className={cn("flex min-h-0 flex-col", className)} data-look-panel={look.tier}>
      {notice && <div className="mb-4 border-b border-line pb-3 text-center md:hidden">{notice}</div>}
      <div className="flex items-baseline justify-between gap-4">
        <HudLabel as="h2" tone="ink" id="in-look-h">
          In this look
        </HudLabel>
        <span className="mono text-[11px] text-ink-3">
          {String(meta.n).padStart(2, "0")}/03 {meta.label}
        </span>
      </div>

      <div className="min-h-0 flex-1 md:overflow-y-auto md:pr-1">
        <HudLabel as="h3" className="mt-4 block">
          Why this look
        </HudLabel>
        <p className="mt-1 text-pretty text-small text-ink-2 md:text-body">{look.reason}</p>
        <PinList aria-labelledby="in-look-h" className="mt-4">
          {placed.map((p) => (
            <PinRow
              key={p.item.id + p.n}
              n={p.n}
              src={p.item.imageUrl ?? undefined}
              thumb={
                p.item.imageUrl ? undefined : (
                  <span aria-hidden className="absolute inset-3 rounded-[2px]" style={{ background: p.item.colors[0]?.hex ?? "var(--surface-2)" }} />
                )
              }
              name={p.item.name}
              meta={metaOf(p)}
              selected={pin === p.n}
              onSelect={() => onPin(pin === p.n ? null : p.n)}
            />
          ))}
        </PinList>

      </div>

      <div className="mt-5 border-t border-line pt-4">
        <div className="flex items-center gap-2">
          <Button
            variant={worn ? "secondary" : "primary"}
            disabled={busy || worn}
            onClick={() => onFeedback("wore")}
            icon={worn ? <CheckIcon size={18} /> : undefined}
            className={cn("flex-1", worn && "text-ok disabled:opacity-100")}
          >
            {worn ? "Worn today" : "Wore it"}
          </Button>
          <button
            type="button"
            aria-label="Like this look"
            aria-pressed={given === "up"}
            disabled={busy || worn}
            onClick={() => onFeedback("up")}
            className={cn(iconBtn, given === "up" ? "border-inverse bg-inverse text-on-inverse" : "border-control text-ink-2 hover:border-ink hover:text-ink")}
          >
            <ThumbsUpIcon size={20} />
          </button>
          <button
            type="button"
            aria-label="Not for me"
            aria-pressed={given === "down"}
            disabled={busy || worn}
            onClick={() => onFeedback("down")}
            className={cn(iconBtn, given === "down" ? "border-inverse bg-inverse text-on-inverse" : "border-control text-ink-2 hover:border-ink hover:text-ink")}
          >
            <ThumbsDownIcon size={20} />
          </button>
        </div>
        {extra && <div className="mt-2 flex flex-wrap gap-2 [&>*]:flex-1">{extra}</div>}
      </div>
    </section>
  );
}
