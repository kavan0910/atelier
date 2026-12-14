"use client";
import { useEffect, useState } from "react";
import type { DayContext } from "@/lib/calendar/day";
import type { LookDTO, LooksBatchDTO } from "@/lib/stylist/dto";
import { EditIcon } from "@/components/room";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Sheet } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/components/ui/cn";
import { LookOnHook, SeenBy } from "./look-row";
import { OCCASION_LABEL, OCCASION_OPTIONS } from "./types";
import { at, dateRange, longDate } from "./dates";
import * as api from "./api";

type Ev = DayContext["events"][number];

function fmtTime(e: Ev): string {
  if (e.allDay) return "All day";
  return new Date(e.startsAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

const TIER_LABEL = { safe: "Safe", elevated: "Elevated", wildcard: "Wildcard" } as const;

/** Days with occasions stay as their own page; runs of free days fold into one ruled line. */
type Block = { kind: "day"; day: DayContext } | { kind: "free"; from: string; to: string; count: number };
function toBlocks(days: DayContext[]): Block[] {
  const out: Block[] = [];
  for (const d of days) {
    const last = out[out.length - 1];
    if (d.events.length) out.push({ kind: "day", day: d });
    else if (last?.kind === "free") Object.assign(last, { to: d.date, count: last.count + 1 });
    else out.push({ kind: "free", from: d.date, to: d.date, count: 1 });
  }
  return out;
}

/**
 * The appointment book: 14 days of calendar occasions, each with its dress code (tap to change), who will be
 * there, and the look planned for it, hung on one hook.
 */
export function Agenda({
  today,
  days,
  planned,
  onChanged,
  hasCalendars,
}: {
  today: string;
  days: DayContext[];
  planned: Record<string, LookDTO>;
  onChanged: () => Promise<void>;
  hasCalendars: boolean;
}) {
  const [occFor, setOccFor] = useState<Ev | null>(null);
  const [planFor, setPlanFor] = useState<Ev | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const total = days.reduce((s, d) => s + d.events.length, 0);
  const nextDay = days.find((d) => d.events.length)?.date;

  if (!hasCalendars) {
    return (
      <div className="max-w-xl py-2">
        <p className="m-0 text-subheading font-medium text-ink">No calendar connected</p>
        <p className="mt-2 text-small text-ink-2">Connect a private iCal link to list your occasions here with a dress code for each and the people you will see.</p>
        <Button href="#calendars" variant="secondary" size="sm" className="mt-5">
          Connect a calendar
        </Button>
      </div>
    );
  }

  return (
    <div>
      {total === 0 && <p className="mb-4 text-small text-ink-2">No occasions in the next 14 days. Choose one on Today, or plan a trip below.</p>}
      <ol>
        {toBlocks(days).map((b) => {
          if (b.kind === "free") {
            return (
              <li key={b.from} className="mono border-b border-line py-3 text-[12px] text-ink-3 md:pl-[16rem] lg:pl-[19rem]">
                {b.count === 1 ? `Nothing on ${longDate(b.from)}` : `Nothing from ${dateRange(b.from, b.to)}`}
              </li>
            );
          }
          const d = b.day;
          const isToday = d.date === today;
          const isNext = d.date === nextDay;
          const day = at(d.date);
          return (
            <li key={d.date} className="grid gap-x-8 gap-y-4 border-b border-line py-6 md:grid-cols-[14rem_minmax(0,1fr)] md:py-8 lg:grid-cols-[17rem_minmax(0,1fr)]">
              <div className="flex flex-wrap items-center gap-x-3 md:block">
                <h3 className="display m-0 text-[28px] leading-[1.02] text-ink md:text-[30px] lg:text-[34px]">
                  <span className="md:block">{day.toLocaleDateString("en-GB", { weekday: "long" })}</span>{" "}
                  <span className="md:block">{day.toLocaleDateString("en-GB", { day: "numeric", month: "long" })}</span>
                </h3>
                {(isToday || isNext) && (
                  <span className={cn("mono inline-block rounded-pin md:mt-3 px-1.5 py-0.5 text-[11px]", isToday ? "bg-inverse text-on-inverse" : "border border-control text-ink-2")}>
                    {isToday ? "Today" : "Next"}
                  </span>
                )}
              </div>
              <div className="min-w-0 divide-y divide-line">
                {d.events.map((e) => (
                  <Appointment
                    key={e.id}
                    e={e}
                    look={planned[e.id]}
                    isToday={isToday}
                    isPrimary={e.id === d.primaryEventId && d.events.length > 1}
                    busy={busy}
                    onOccasion={() => setOccFor(e)}
                    onPlan={() => setPlanFor(e)}
                    onWore={async (lookId) => {
                      setBusy(`wore:${e.id}`);
                      setErr(null);
                      try {
                        await api.woreForEvent(e.id, lookId);
                        await onChanged();
                      } catch (x) {
                        setErr(x instanceof Error ? x.message : "Couldn't log it.");
                      } finally {
                        setBusy(null);
                      }
                    }}
                  />
                ))}
              </div>
            </li>
          );
        })}
      </ol>
      {err && (
        <p role="alert" className="mt-3 text-small text-danger">
          {err}
        </p>
      )}

      <Sheet open={!!occFor} onClose={() => setOccFor(null)} title="Dress code" description={occFor?.title}>
        {occFor && (
          <div className="space-y-5">
            <div className="flex flex-wrap gap-2">
              {OCCASION_OPTIONS.map((o) => (
                <Chip
                  key={o}
                  selected={occFor.effectiveOccasion === o}
                  disabled={!!busy}
                  onClick={async () => {
                    setBusy("occ");
                    try {
                      await api.setOccasion(occFor.id, o === occFor.occasion ? null : o);
                      await onChanged();
                      setOccFor(null);
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  {OCCASION_LABEL[o]}
                </Chip>
              ))}
            </div>
            <p className="text-small text-ink-2">
              Atelier guessed {OCCASION_LABEL[occFor.occasion ?? "casual"] ?? occFor.occasion} from the title.
              {occFor.occasionOverride ? " You changed it." : " Your choice is kept when the calendar syncs."}
            </p>
            {occFor.occasionOverride && (
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  await api.setOccasion(occFor.id, null);
                  await onChanged();
                  setOccFor(null);
                }}
              >
                Use Atelier&apos;s guess
              </Button>
            )}
          </div>
        )}
      </Sheet>

      <PlanOutfitSheet
        event={planFor}
        onClose={() => setPlanFor(null)}
        onSaved={async () => {
          setPlanFor(null);
          await onChanged();
        }}
      />
    </div>
  );
}

function Appointment({
  e,
  look,
  isToday,
  isPrimary,
  busy,
  onOccasion,
  onPlan,
  onWore,
}: {
  e: Ev;
  look?: LookDTO;
  isToday: boolean;
  isPrimary: boolean;
  busy: string | null;
  onOccasion: () => void;
  onPlan: () => void;
  onWore: (lookId: string) => void;
}) {
  return (
    <article className="grid gap-x-10 gap-y-4 py-5 first:pt-0 last:pb-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="mono text-[13px] text-ink">{fmtTime(e)}</span>
          <button
            type="button"
            onClick={onOccasion}
            aria-label={`Occasion: ${OCCASION_LABEL[e.effectiveOccasion]}. Change`}
            className={cn(
              "mono -my-2 inline-flex min-h-11 items-center gap-1.5 text-[12px] uppercase tracking-[0.06em] transition-colors duration-[var(--dur-quick)] hover:text-ink",
              e.occasionOverride ? "text-ink" : "text-ink-2",
            )}
          >
            <span className="underline decoration-line-strong underline-offset-4">{OCCASION_LABEL[e.effectiveOccasion]}</span>
            <EditIcon size={13} className="text-ink-3" />
          </button>
          {isPrimary && <span className="hud">Dress for this one</span>}
        </div>
        <h4 className="m-0 mt-1 text-subheading font-medium text-ink">{e.title}</h4>
        {e.location && <p className="m-0 mt-0.5 text-small text-ink-3">{e.location}</p>}
        <SeenBy names={e.attendees} className="mt-2" />
      </div>
      <div className="min-w-0">
        {look ? (
          <>
            <LookOnHook items={look.items} label={`Planned, ${TIER_LABEL[look.tier]}`} selected />
            <div className="mt-3 flex flex-wrap gap-2">
              {isToday && (
                <Button size="sm" variant="primary" loading={busy === `wore:${e.id}`} onClick={() => onWore(look.id)}>
                  Wore it
                </Button>
              )}
              <Button size="sm" variant="ghost" className="-ml-3" onClick={onPlan}>
                Change look
              </Button>
            </div>
          </>
        ) : (
          <Button size="sm" variant="secondary" onClick={onPlan}>
            Plan a look
          </Button>
        )}
      </div>
    </article>
  );
}

function PlanOutfitSheet({ event, onClose, onSaved }: { event: Ev | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const [batch, setBatch] = useState<LooksBatchDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const generate = async (ev: Ev, exclude?: string) => {
    setLoading(true);
    setErr(null);
    try {
      setBatch(await api.looksForEvent(ev.id, exclude));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't make looks for this occasion.");
    } finally {
      setLoading(false);
    }
  };

  const eventId = event?.id;
  useEffect(() => {
    if (!event) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset when a different event opens
    setBatch(null);
    void generate(event);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- regenerate only when the event changes
  }, [eventId]);

  return (
    <Sheet
      open={!!event}
      onClose={onClose}
      title="Plan a look"
      description={
        event
          ? `${event.title}. ${OCCASION_LABEL[event.effectiveOccasion]}.${event.attendees.length ? " Avoids pieces these people have already seen you in." : ""}`
          : undefined
      }
      side="right"
    >
      {loading && (
        <div className="grid place-items-center gap-3 py-12">
          <Spinner size={28} label="Making three looks" />
          <p className="text-small text-ink-2">Making three looks</p>
        </div>
      )}
      {err && (
        <p role="alert" className="py-4 text-small text-danger">
          {err}
        </p>
      )}
      {!loading && batch?.status === "insufficient" && <p className="py-6 text-small text-ink-2">{batch.message}</p>}
      {!loading && batch?.status === "ok" && event && (
        <div className="space-y-8 pt-2">
          {batch.looks.map((l, i) => (
            <div key={l.id} className={cn("space-y-3", i > 0 && "border-t border-line pt-6")}>
              <LookOnHook items={l.items} n={i + 1} label={TIER_LABEL[l.tier]} />
              <p className="m-0 text-small text-ink-2">{l.reason}</p>
              <Button
                size="sm"
                loading={saving === l.id}
                onClick={async () => {
                  setSaving(l.id);
                  try {
                    await api.planLook(event.id, l.id);
                    await onSaved();
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : "Couldn't save.");
                  } finally {
                    setSaving(null);
                  }
                }}
              >
                Choose this look
              </Button>
            </div>
          ))}
          <Button variant="secondary" size="sm" onClick={() => generate(event, batch.batchId ?? undefined)}>
            Show three other looks
          </Button>
        </div>
      )}
    </Sheet>
  );
}
