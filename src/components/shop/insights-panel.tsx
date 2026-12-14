import type { ReactNode } from "react";
import type { ItemLite } from "@/lib/money/dto";
import type { CpwRow, DeclutterAction, Insights } from "@/lib/money/insights-core";
import { formatMoney } from "@/lib/money/currency";
import { HudLabel } from "@/components/studio";
import { cn } from "@/components/ui";
import { ProductThumb } from "./product-image";

const times = (n: number) => `${n} ${n === 1 ? "time" : "times"}`;

/** One figure: HUD label, large mono number, a short mono note. */
function Figure({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="min-w-0 border-t border-line-strong pt-3">
      <p className="hud m-0">{label}</p>
      <p className="mono m-0 mt-2 text-[28px] font-medium leading-none tracking-[-0.01em] text-ink md:text-[32px]">{value}</p>
      {note && <p className="mono m-0 mt-2 text-[12px] text-ink-3">{note}</p>}
    </div>
  );
}

function CpwList({ title, note, rows, owned }: { title: string; note: string; rows: CpwRow[]; owned: Record<string, ItemLite> }) {
  return (
    <div className="min-w-0">
      <h3 className="display m-0 text-heading text-ink">{title}</h3>
      <p className="mt-1 text-small text-ink-3">{note}</p>
      {rows.length === 0 ? (
        <p className="mt-4 text-small text-ink-2">Add prices to pieces you own to see this.</p>
      ) : (
        <ol className="mt-4 border-t border-line">
          {rows.map((r, i) => {
            const it = owned[r.id];
            return (
              <li key={r.id} className="flex items-center gap-3 border-b border-line py-3">
                <span className="mono w-6 shrink-0 text-[11px] text-ink-3">{String(i + 1).padStart(2, "0")}</span>
                <ProductThumb item={it} />
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-[15px] text-ink">{it?.name || it?.category || "Item"}</p>
                  <p className="mono m-0 text-[12px] text-ink-3">
                    {formatMoney(r.price, r.currency)}, worn {times(r.wears)}
                  </p>
                </div>
                <p className="mono m-0 shrink-0 text-right">
                  <span className="block text-[15px] font-medium text-ink">{formatMoney(r.cpw, r.currency)}</span>
                  <span className="block text-[11px] text-ink-3">a wear</span>
                </p>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

const ACTION: Record<DeclutterAction, string> = { sell: "Sell", donate: "Donate", keep: "Keep" };

/** Insights: wardrobe value as figures, cost per wear best and worst, and pieces to sell, donate or keep. */
export function InsightsPanel({ insights, owned }: { insights: Insights; owned: Record<string, ItemLite> }) {
  const { valueByCurrency, valueHome, homeCurrency, costPerWear, declutter, neverWorn, dormant, duplicates, ownedCount } = insights;
  const resting = neverWorn.length + dormant.length;
  return (
    <div className="grid grid-cols-1 gap-16">
      <section aria-label="Wardrobe value" className="grid grid-cols-2 gap-x-6 gap-y-8 lg:grid-cols-4">
        <Figure
          label="Wardrobe value"
          value={valueHome != null ? formatMoney(valueHome, homeCurrency, { compact: valueHome >= 1e5 }) : "No prices yet"}
          note={`${ownedCount} pieces, in ${homeCurrency}`}
        />
        {valueByCurrency.map((v) => (
          <Figure key={v.currency} label={`Paid in ${v.currency}`} value={formatMoney(v.total, v.currency)} note={`${v.count} priced pieces`} />
        ))}
        <Figure
          label="Resting"
          value={resting}
          note={`${neverWorn.length} never worn, ${dormant.length} not in 180 days, ${duplicates.length} ${duplicates.length === 1 ? "set" : "sets"} of near duplicates`}
        />
      </section>

      <section className="grid gap-12 md:grid-cols-2 md:gap-16">
        <CpwList title="Best value" note="Lowest cost per wear" rows={costPerWear.best} owned={owned} />
        <CpwList title="Worst value" note="Highest cost per wear" rows={costPerWear.worst} owned={owned} />
      </section>

      <section aria-labelledby="declutter">
        <HudLabel as="p" className="m-0">
          Declutter
        </HudLabel>
        <h3 id="declutter" className="display mt-2 text-heading text-ink">
          Pieces to sell, donate or keep
        </h3>
        {declutter.length === 0 ? (
          <p className="mt-4 text-small text-ink-2">Nothing to let go of. Every piece has been worn recently.</p>
        ) : (
          <ul className="mt-5 grid border-t border-line md:grid-cols-2 md:gap-x-12 xl:grid-cols-3">
            {declutter.slice(0, 12).map((d) => {
              const it = owned[d.id];
              return (
                <li key={d.id} className="flex gap-3 border-b border-line py-4">
                  <ProductThumb item={it} className="size-16" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="m-0 truncate text-[15px] text-ink">{it?.name || it?.category || "Item"}</p>
                      <span className={cn("hud shrink-0", d.action !== "keep" && "text-ink")}>{ACTION[d.action]}</span>
                    </div>
                    <ul className="mt-1 space-y-0.5 text-[13px] leading-snug text-ink-3">
                      {d.reasons.map((r) => (
                        <li key={r}>{r}</li>
                      ))}
                    </ul>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
