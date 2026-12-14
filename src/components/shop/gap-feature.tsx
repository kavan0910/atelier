/* eslint-disable @next/next/no-img-element -- user files come from an authenticated route */
import type { GapDTO, ItemLite } from "@/lib/money/dto";
import { imageUrl } from "@/lib/wardrobe/constants";
import { FloatingProduct, HudLabel, PinMark, Stage } from "@/components/studio";
import { Button, cn } from "@/components/ui";

const OCC: Record<string, string> = { office: "office", casual: "casual", date: "dates", party: "parties", celebration: "celebrations", wedding: "weddings", festive: "celebrations", gym: "the gym", travel: "travel", formal: "formal events", lounge: "lounging" };

function list(words: string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

function Swatch({ hex, className }: { hex: string; className?: string }) {
  return <span aria-hidden className={cn("block shrink-0 rounded-pin shadow-[inset_0_0_0_1px_var(--line-strong)]", className)} style={{ background: hex }} />;
}

const missing = (g: GapDTO) => `You have no ${g.label.charAt(0).toLowerCase()}${g.label.slice(1)}`;

/**
 * The wardrobe's biggest gap as one editorial block: said literally ("You have no navy blazer"), how many looks
 * it unlocks as a figure, and one example look on the studio floor: the pieces you own, numbered, plus the
 * missing piece as a colour square. Runners-up are a quiet list below.
 * Reusable elsewhere: <GapFeature gaps={[gap]} owned={…} compact />.
 */
export function GapFeature({ gaps, owned, compact }: { gaps: GapDTO[]; owned: Record<string, ItemLite>; compact?: boolean }) {
  const [top, ...rest] = gaps;
  if (!top) return null;
  const example = top.exampleWith.map((id) => owned[id]).filter(Boolean).slice(0, 3);
  const occasions = Object.keys(top.byOccasion).slice(0, 4).map((k) => OCC[k] ?? k);
  const showLook = !compact && example.length > 0;
  return (
    <section aria-labelledby="gap-top" className="min-w-0">
      <div className={cn("grid grid-cols-1 gap-8", showLook && "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-center lg:gap-12")}>
        <div className="min-w-0">
          <HudLabel as="p" className="m-0">
            The one piece that unlocks the most
          </HudLabel>
          <h2 id="gap-top" className="display mt-4 text-title text-ink">
            {missing(top)}
          </h2>
          <p className="mt-4 max-w-xl text-body text-ink-2">{top.why}</p>
          <p className="mt-6 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="mono text-[40px] font-medium leading-none tracking-[-0.02em] text-ink">{top.looks.toLocaleString("en-CA")}</span>
            <span className="text-body text-ink-2">
              new {top.looks === 1 ? "look" : "looks"}
              {occasions.length ? ` for ${list(occasions)}` : ""}
            </span>
          </p>
          {!compact && (
            <Button href="/add?mode=link&next=/shop" variant="primary" className="mt-7">
              Add a product link
            </Button>
          )}
        </div>
        {showLook && (
          <figure className="m-0 min-w-0" aria-label={`Example look: ${example.map((i) => i.name || i.category).join(", ")} and the ${top.label.toLowerCase()}`}>
            <Stage className="h-[260px] md:h-[340px]" label={<HudLabel>One new look</HudLabel>} meta={<span className="mono text-[11px] text-ink-2">{String(example.length + 1).padStart(2, "0")} pieces</span>}>
              <ol className="absolute inset-x-4 bottom-[12%] top-[18%] grid gap-2 md:inset-x-8 md:gap-4" style={{ gridTemplateColumns: `repeat(${example.length + 1}, minmax(0, 1fr))` }}>
                {example.map((it, i) => {
                  const src = imageUrl(it.cutoutImage) ?? imageUrl(it.originalImage);
                  return (
                    <li key={it.id} className="relative flex min-w-0 items-end">
                      <FloatingProduct className="w-full" ratio="3/4">
                        {src ? <img src={src} alt="" decoding="async" className="size-full object-contain object-bottom" /> : <Swatch hex={it.colors[0]?.hex ?? "var(--surface-2)"} className="m-auto size-1/2" />}
                      </FloatingProduct>
                      <PinMark n={i + 1} size={20} className="absolute left-0 top-0 text-[11px]" />
                    </li>
                  );
                })}
                <li className="relative flex min-w-0 items-end">
                  <div className="grid aspect-[3/4] w-full place-items-center rounded-[4px] border border-dashed border-control">
                    <Swatch hex={top.color.hex} className="size-1/3" />
                  </div>
                  <PinMark n={example.length + 1} selected tone="ui" size={20} className="absolute left-0 top-0 text-[11px]" />
                </li>
              </ol>
            </Stage>
            <figcaption className="mt-3 grid gap-2" style={{ gridTemplateColumns: `repeat(${example.length + 1}, minmax(0, 1fr))` }}>
              {example.map((it, i) => (
                <span key={it.id} className="min-w-0">
                  <span className="hud block">{String(i + 1).padStart(2, "0")} Yours</span>
                  <span className="block truncate text-[13px] text-ink-2">{it.name || it.category}</span>
                </span>
              ))}
              <span className="min-w-0">
                <span className="hud block text-ink">{String(example.length + 1).padStart(2, "0")} Missing</span>
                <span className="block truncate text-[13px] text-ink">{top.label}</span>
              </span>
            </figcaption>
          </figure>
        )}
      </div>
      {!compact && rest.length > 0 && (
        <div className="mt-12">
          <HudLabel as="h3">Also missing</HudLabel>
          <ul className="mt-3 grid border-t border-line sm:grid-cols-2 sm:gap-x-8 lg:grid-cols-3">
            {rest.map((g) => (
              <li key={g.key} className="flex items-center gap-3 border-b border-line py-3">
                <Swatch hex={g.color.hex} className="size-5" />
                <p className="m-0 min-w-0 flex-1 truncate text-[15px] text-ink">{missing(g)}</p>
                <p className="mono m-0 shrink-0 text-[12px] text-ink-2">
                  {g.looks.toLocaleString("en-CA")} {g.looks === 1 ? "look" : "looks"}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
