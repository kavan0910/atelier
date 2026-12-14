"use client";
import { HudLabel } from "@/components/studio";
import { cn } from "@/components/ui/cn";
import { garmentImage } from "./look-row";
import { OCCASION_LABEL, type HistoryEntry } from "./types";
import { at, longDate, monthYear } from "./dates";

/**
 * What you wore, newest first, as a contact sheet: one frame per outfit (the pieces laid out on the studio
 * surface), the date and occasion in mono under it, and who saw it. Check here before repeating an outfit for
 * the same people. Grouped by month.
 */
export function History({ entries }: { entries: HistoryEntry[] }) {
  if (!entries.length) {
    return <p className="text-small text-ink-2">No outfits logged yet. Tap Wore it on Today and the outfit is listed here with who saw it.</p>;
  }
  const groups: { month: string; items: HistoryEntry[] }[] = [];
  for (const e of entries) {
    const m = monthYear(e.wornOn);
    const g = groups[groups.length - 1];
    if (g?.month === m) g.items.push(e);
    else groups.push({ month: m, items: [e] });
  }
  let frame = 0;
  return (
    <div className="space-y-12">
      {groups.map((g) => (
        <section key={g.month} aria-label={g.month}>
          <HudLabel as="h3" tone="ink">
            {g.month}
          </HudLabel>
          <ol className="mt-4 grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-3 md:gap-x-4 lg:grid-cols-5 2xl:grid-cols-6">
            {g.items.map((e) => {
              frame += 1;
              const what = e.eventTitle ?? (e.occasion ? (OCCASION_LABEL[e.occasion.toLowerCase()] ?? e.occasion) : null);
              const pieces = e.items.slice(0, 4);
              const cols = pieces.length <= 1 ? 1 : 2;
              return (
                <li key={e.id} className="min-w-0">
                  <figure className="m-0" aria-label={`${longDate(e.wornOn)}: ${e.items.map((i) => i.name || i.category).join(", ")}`}>
                    <div className="studio-stage relative aspect-[4/5] overflow-hidden rounded-[6px]">
                      <span className="mono absolute left-2 top-2 z-[1] text-[10px] text-ink-3">{String(frame).padStart(2, "0")}A</span>
                      <span className="mono absolute right-2 top-2 z-[1] text-[10px] text-ink-3">{e.items.length} pcs</span>
                      <ul aria-hidden className={cn("absolute inset-[12%_8%_8%] grid place-items-center gap-1", cols === 2 ? "grid-cols-2" : "grid-cols-1")}>
                        {pieces.map((it) => (
                          <li key={it.id} className="relative size-full">
                            {garmentImage(it, "p-[6%]") ?? <span className="absolute inset-[30%] rounded-pin" style={{ background: it.colors[0]?.hex ?? "var(--surface-2)" }} />}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <figcaption className="mt-2.5">
                      <p className="mono m-0 text-[12px] text-ink">
                        {at(e.wornOn).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}
                      </p>
                      {what && <p className="m-0 mt-0.5 truncate text-small text-ink-2">{what}</p>}
                      {e.attendees.length > 0 ? (
                        <p className="m-0 mt-1.5 text-[13px] leading-snug text-ink-2">
                          <span className="hud mr-1.5">Seen by</span>
                          {e.attendees.slice(0, 4).join(", ")}
                          {e.attendees.length > 4 ? ` and ${e.attendees.length - 4} more` : ""}
                        </p>
                      ) : (
                        <p className="hud m-0 mt-1.5">Seen by no one listed</p>
                      )}
                    </figcaption>
                  </figure>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
