"use client";
import type { ReactNode } from "react";
import type { LookDTO } from "@/lib/stylist/dto";
import { HudLabel, Lineup, MetaBlock, Pin, ProgressStrip, PushIn, Stage, type FocusRect } from "@/components/studio";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/components/ui/cn";
import { FlatLay, type Placed } from "./look-figure";
import { TIER_META } from "./look-panel";

export type RunwayLook = { look: LookDTO; placed: Placed[] };

/** The figure size: every look is 3:4 and as tall as the figure area (a size container) allows. */
const FIGURE = "h-[min(100cqh,133cqw)] aspect-[3/4]";

/**
 * Today's runway: the three looks stand in a Lineup on the studio Stage, each as its combination of pieces (a flat
 * lay). The centred look carries the numbered pins; a pin pushes the camera in to its piece. No try-on: Today shows
 * the combinations only.
 */
export function Runway({
  looks,
  index,
  onIndex,
  pin,
  onPin,
  composing,
  meta,
  notice,
  className,
}: {
  looks: RunwayLook[];
  index: number;
  onIndex: (i: number) => void;
  /** The selected pin number on the centred look. */
  pin: number | null;
  onPin: (n: number | null) => void;
  composing: boolean;
  /** HUD readout lines (date, weather, occasion). The look line is added here. */
  meta: [string, string][];
  /** One line under the figure. */
  notice?: ReactNode;
  className?: string;
}) {
  const cur = looks[index];
  const tier = cur ? TIER_META[cur.look.tier] : null;
  const num = tier ? String(tier.n).padStart(2, "0") : "00";
  const focus: FocusRect | null = pin != null && cur ? (cur.placed.find((p) => p.n === pin)?.focus ?? null) : null;

  return (
    <Stage
      as="section"
      aria-label="Look stage"
      className={cn("flex flex-col", className)}
      label={
        cur && tier ? (
          <div>
            <HudLabel>Look {num}</HudLabel>
            <p className="display mt-1 text-heading text-ink">{tier.label}</p>
          </div>
        ) : null
      }
      meta={cur ? <MetaBlock lines={[...meta, ["look", `${num}/03 ${cur.look.id.slice(-6)}`]]} /> : null}
      metaHideOnPhone
    >
      {/* The figure area: between the HUD label and the strip. */}
      <div className="relative isolate z-[1] min-h-0 flex-1 pt-[4.5rem] md:pt-24">
        <Lineup
          label="Today's looks"
          index={index}
          onIndexChange={onIndex}
          itemLabel={(i) => `${TIER_META[looks[i].look.tier].label} look`}
          spacing={0.9}
          className="h-full w-full pb-2 [container-type:size]"
        >
          {looks.map((l, i) => (
            <LookTile key={l.look.id} entry={l} centred={i === index} pin={i === index ? pin : null} onPin={onPin} focus={i === index ? focus : null} />
          ))}
        </Lineup>
        {composing && (
          <div role="status" className="absolute inset-0 z-[5] grid place-items-center bg-canvas/60">
            <span className="flex items-center gap-3 text-body text-ink-2">
              <Spinner size={18} label="Composing looks" />
              Composing three looks…
            </span>
          </div>
        )}
      </div>

      {/* Under the figure: the one-line notice, the hint and the strip. */}
      <div className="relative z-[3] px-4 pb-8 md:px-6 md:pb-5">
        {/* Phones show the notice in the sheet section under the stage instead. */}
        <div className="flex min-h-6 items-center justify-center gap-2 text-center max-md:[&>p]:hidden" aria-live="polite">
          {notice ??
            (cur && (
              <span className="hud">{pin != null ? "Tap beside the piece to zoom out" : "Tap a pin to look closer"}</span>
            ))}
        </div>
        <div className="mt-1 flex items-end gap-4">
          <ProgressStrip
            count={looks.length}
            index={index}
            labels={looks.map((l) => TIER_META[l.look.tier].label)}
            onSelect={onIndex}
            label="Looks"
            className="min-w-0 flex-1 md:max-w-[28rem]"
          />
        </div>
      </div>
    </Stage>
  );
}

/** One look in the lineup: its pieces as a flat lay, and on the centred look its pins and the camera. */
function LookTile({
  entry: { look, placed },
  centred,
  pin,
  onPin,
  focus,
}: {
  entry: RunwayLook;
  centred: boolean;
  pin: number | null;
  onPin: (n: number | null) => void;
  focus: FocusRect | null;
}) {
  const label = TIER_META[look.tier].label;
  const body = <FlatLay placed={placed} />;

  return (
    <article aria-label={`${label} look`} className={cn("relative", FIGURE)} data-look-tier={look.tier}>
      {centred ? (
        <PushIn focus={focus} onExit={() => onPin(null)} className="absolute inset-0 overflow-visible!" exitLabel="Zoom out">
          {body}
          {placed.map((p) => (
            <Pin
              key={p.item.id + p.n}
              n={p.n}
              label={p.item.name}
              x={p.pin[0]}
              y={p.pin[1]}
              selected={pin === p.n}
              onClick={() => onPin(pin === p.n ? null : p.n)}
            />
          ))}
        </PushIn>
      ) : (
        body
      )}
    </article>
  );
}
