"use client";
import { useCallback, useState, type ReactNode } from "react";
import type { DayContext } from "@/lib/calendar/day";
import type { LookDTO } from "@/lib/stylist/dto";
import { HudLabel } from "@/components/studio";
import { Agenda } from "./agenda";
import { Calendars } from "./calendars";
import { History } from "./history";
import { Trips } from "./trips";
import type { CalendarDTO, HistoryEntry, TripDTO, WardrobeLite } from "./types";
import { longDate, plural } from "./dates";
import * as api from "./api";

const SECTIONS = [
  { id: "agenda", label: "Agenda" },
  { id: "trips", label: "Trips" },
  { id: "history", label: "Worn" },
  { id: "calendars", label: "Calendars" },
] as const;

export type PlanScreenProps = {
  today: string;
  agenda: DayContext[];
  planned: Record<string, LookDTO>;
  calendars: CalendarDTO[];
  trips: TripDTO[];
  history: HistoryEntry[];
  wardrobe: WardrobeLite[];
  hasHomeCity: boolean;
};

/**
 * Plan: the agenda, trips, what you wore and calendar settings. Calendar occasions for 14 days with a planned look each,
 * trips with their capsule and packing list, what you wore and who saw it, and calendar connections.
 */
export function PlanScreen(props: PlanScreenProps) {
  const { today, history, wardrobe, hasHomeCity } = props;
  const [agenda, setAgenda] = useState(props.agenda);
  const [planned, setPlanned] = useState(props.planned);
  const [calendars, setCalendars] = useState(props.calendars);
  const [trips, setTrips] = useState(props.trips);

  const refreshAgenda = useCallback(async () => {
    try {
      const r = await api.fetchAgenda(today);
      setAgenda(r.days);
      setPlanned(r.planned);
    } catch {
      /* keep what we have */
    }
  }, [today]);

  const eventCount = agenda.reduce((s, d) => s + d.events.length, 0);
  const plannedCount = agenda.flatMap((d) => d.events).filter((e) => planned[e.id]).length;
  const upcomingTrips = trips.filter((t) => t.endDate >= today).length;

  return (
    <main className="mx-auto w-full max-w-[1680px] px-4 pb-[calc(var(--nav-h)+48px)] pt-6 md:px-10 md:pb-24 md:pt-10 xl:px-16">
      <header className="grid gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div>
          <HudLabel>{longDate(today)}</HudLabel>
          <h1 className="display rise-in mt-2 text-hero text-ink">Plan</h1>
          <p className="mt-3 max-w-xl text-body text-ink-2">
            {calendars.length
              ? `${plural(eventCount, "occasion")} in the next 14 days, ${plannedCount} with a look planned.`
              : "Connect a calendar to plan a look for each occasion."}
            {upcomingTrips ? ` ${plural(upcomingTrips, "trip")} coming up.` : ""}
          </p>
          {!hasHomeCity && <p className="mt-1 text-small text-ink-3">Set a home city on Today to plan with the weather.</p>}
        </div>
        <nav aria-label="Plan sections" className="no-scrollbar -mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
          <ul className="flex gap-1 border-b border-line lg:border-b-0">
            {SECTIONS.map((s, i) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  data-no-curtain
                  className="inline-flex min-h-11 shrink-0 items-baseline gap-1.5 px-2 pt-3 text-small text-ink-2 transition-colors duration-[var(--dur-quick)] first:pl-0 hover:text-ink"
                >
                  <span aria-hidden className="mono text-[11px] text-ink-3">{String(i + 1).padStart(2, "0")}</span>
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <Section id="agenda" n={1} title="Next 14 days" className="mt-12 scroll-mt-24 md:mt-16">
        <Agenda today={today} days={agenda} planned={planned} onChanged={refreshAgenda} hasCalendars={calendars.length > 0} />
      </Section>

      <Section id="trips" n={2} title="Trips" note="Each trip gets a capsule from your wardrobe and the forecast, an outfit for every day and a packing list.">
        <Trips today={today} trips={trips} wardrobe={wardrobe} onChange={setTrips} />
      </Section>

      <Section id="history" n={3} title="Worn, and seen by" note="The last 90 days. Check who has seen an outfit before you wear it again for them.">
        <History entries={history} />
      </Section>

      <Section id="calendars" n={4} title="Calendars">
        <Calendars
          calendars={calendars}
          onChange={async (c) => {
            setCalendars(c);
            await refreshAgenda();
          }}
        />
      </Section>
    </main>
  );
}

function Section({ id, n, title, note, className, children }: { id: string; n: number; title: string; note?: string; className?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className={className ?? "mt-20 scroll-mt-24 md:mt-28"}>
      <div className="mb-6 flex flex-wrap items-baseline gap-x-4 gap-y-2 border-b border-line pb-3">
        <span aria-hidden className="mono text-[12px] text-ink-3">{String(n).padStart(2, "0")}</span>
        <h2 id={`${id}-h`} className="display m-0 text-title text-ink">
          {title}
        </h2>
        {note && <p className="m-0 basis-full text-small text-ink-3 md:ml-auto md:max-w-md md:basis-auto md:text-right">{note}</p>}
      </div>
      {children}
    </section>
  );
}
