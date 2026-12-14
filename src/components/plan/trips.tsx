"use client";
import { useMemo, useState } from "react";
import type { GeoPlace } from "@/lib/weather/types";
import { essentialsFor } from "@/lib/packing/essentials";
import { CheckIcon, PlusIcon } from "@/components/room";
import { FloatingProduct, HudLabel, PinMark, Stage } from "@/components/studio";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/components/ui/cn";
import { LookOnHook, garmentImage } from "./look-row";
import { inputClass } from "@/components/ui/input";
import { OCCASION_LABEL, OCCASION_OPTIONS, type TripDTO, type WardrobeLite } from "./types";
import { addDays, dateRange, fieldClass, plural, shortDate } from "./dates";
import * as api from "./api";

const MAX_DAYS = 30;

function datesBetween(a: string, b: string): string[] {
  const out: string[] = [];
  for (let d = a; d <= b && out.length < MAX_DAYS; d = addDays(d, 1)) out.push(d);
  return out;
}
const city = (name: string) => name.split(",")[0];

/**
 * Trips as cards: the city in heavy type, the dates in mono, the capsule standing on the studio floor and how much
 * of it is packed. A card opens the trip: capsule lineup, the outfit for each day and the packing list.
 */
export function Trips({ today, trips, wardrobe, onChange }: { today: string; trips: TripDTO[]; wardrobe: WardrobeLite[]; onChange: (t: TripDTO[]) => void }) {
  const [editing, setEditing] = useState<TripDTO | "new" | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = trips.find((t) => t.id === openId) ?? null;
  const byId = useMemo(() => new Map(wardrobe.map((w) => [w.id, w])), [wardrobe]);

  const upsert = (t: TripDTO) => onChange([t, ...trips.filter((x) => x.id !== t.id)].sort((a, b) => b.startDate.localeCompare(a.startDate)));

  return (
    <div>
      <ul className="grid grid-cols-1 gap-x-4 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {trips.map((t) => {
          const n = datesBetween(t.startDate, t.endDate).length;
          const past = t.endDate < today;
          const pieces = t.plan?.itemIds.length ?? 0;
          const packed = t.plan ? t.packed.filter((k) => t.plan!.itemIds.includes(k)).length : 0;
          const capsule = (t.plan?.itemIds ?? []).map((id) => byId.get(id)).filter((x): x is WardrobeLite => !!x);
          return (
            <li key={t.id} className={cn(past && "opacity-60")}>
              <button
                type="button"
                onClick={() => setOpenId(t.id)}
                aria-label={`${city(t.destination.name)}, ${dateRange(t.startDate, t.endDate)}`}
                className="group block w-full text-left outline-offset-4"
              >
                <Stage corners={false} className="aspect-[4/3] rounded-panel transition-transform duration-[var(--dur-quick)] group-active:scale-[0.99]">
                  <span className="absolute inset-x-4 top-4 z-[2] flex items-start justify-between gap-3">
                    <span className="mono text-[11px] text-ink-2">
                      {shortDate(t.startDate)} to {shortDate(t.endDate)}
                    </span>
                    <span className="mono text-[11px] text-ink-3">
                      {plural(n, "day")}
                      {past && ", finished"}
                    </span>
                  </span>
                  <span className="absolute inset-x-4 top-10 z-[2]">
                    <span className="display block text-[40px] leading-none text-ink md:text-[48px]">{city(t.destination.name)}</span>
                  </span>
                  {capsule.length > 0 ? (
                    <span aria-hidden className="absolute inset-x-4 bottom-[8%] flex h-[46%] items-end justify-center gap-1 [container-type:size]">
                      {capsule.slice(0, 6).map((it) => (
                        <FloatingProduct key={it.id} className="w-full max-w-[min(22%,70cqh)] flex-1" ratio="3/4" lift={4}>
                          {garmentImage(it, "p-0 object-bottom")}
                        </FloatingProduct>
                      ))}
                    </span>
                  ) : (
                    <span className="hud absolute inset-x-4 bottom-5 z-[2]">No capsule yet</span>
                  )}
                </Stage>
              </button>
              <div className="mt-3 flex items-baseline justify-between gap-3">
                <span className="mono text-[12px] text-ink-2">{t.plan ? `${plural(pieces, "piece")}, ${packed} packed` : "Open to build a capsule"}</span>
                {t.plan && pieces > 0 && <span className="mono text-[12px] text-ink-3">{Math.round((packed / pieces) * 100)}%</span>}
              </div>
              {t.plan && pieces > 0 && <PackMeter value={packed} max={pieces} className="mt-2" />}
            </li>
          );
        })}
        <li>
          <button
            type="button"
            onClick={() => setEditing("new")}
            className="group grid aspect-[4/3] w-full place-items-center rounded-panel border border-dashed border-control text-center outline-offset-4 transition-colors duration-[var(--dur-quick)] hover:border-ink"
          >
            <span>
              <span className="mx-auto grid size-11 place-items-center rounded-control border border-control text-ink-2 transition-colors duration-[var(--dur-quick)] group-hover:border-ink group-hover:text-ink">
                <PlusIcon size={20} />
              </span>
              <span className="mt-3 block text-subheading font-medium text-ink">New trip</span>
              <span className="mt-1 block text-small text-ink-3">A capsule for every day away</span>
            </span>
          </button>
        </li>
      </ul>

      <TripEditor
        today={today}
        trip={editing}
        onClose={() => setEditing(null)}
        onSaved={(t) => {
          upsert(t);
          setEditing(null);
          setOpenId(t.id);
        }}
      />
      <TripDetail
        trip={open}
        wardrobe={wardrobe}
        onClose={() => setOpenId(null)}
        onUpdate={upsert}
        onEdit={(t) => {
          setOpenId(null);
          setEditing(t);
        }}
        onDelete={(id) => {
          onChange(trips.filter((t) => t.id !== id));
          setOpenId(null);
        }}
      />
    </div>
  );
}

/** Packed so far: a thin ink rule; the numbers are always in text beside it. */
function PackMeter({ value, max, className }: { value: number; max: number; className?: string }) {
  return (
    <span aria-hidden className={cn("relative block h-[2px] bg-line-strong", className)}>
      <span className="absolute inset-y-0 left-0 bg-ink transition-[width] duration-300 ease-[var(--ease)]" style={{ width: `${max ? (value / max) * 100 : 0}%` }} />
    </span>
  );
}

function TripEditor({ today, trip, onClose, onSaved }: { today: string; trip: TripDTO | "new" | null; onClose: () => void; onSaved: (t: TripDTO) => void }) {
  const existing = trip && trip !== "new" ? trip : null;
  const key = trip === "new" ? "new" : existing?.id ?? "none";
  return (
    <Sheet open={!!trip} onClose={onClose} title={existing ? "Edit trip" : "New trip"} description="Atelier checks the forecast and picks the fewest pieces that cover every day." side="right">
      {trip && <TripForm key={key} today={today} existing={existing} onSaved={onSaved} />}
    </Sheet>
  );
}

function TripForm({ today, existing, onSaved }: { today: string; existing: TripDTO | null; onSaved: (t: TripDTO) => void }) {
  const [dest, setDest] = useState<GeoPlace | null>(existing?.destination ?? null);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<GeoPlace[]>([]);
  const [searching, setSearching] = useState(false);
  const [start, setStart] = useState(existing?.startDate ?? addDays(today, 7));
  const [end, setEnd] = useState(existing?.endDate ?? addDays(today, 10));
  const [occ, setOcc] = useState<string[]>(existing?.occasions ?? []);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const dates = useMemo(() => (end >= start ? datesBetween(start, end) : []), [start, end]);

  const search = async () => {
    if (q.trim().length < 2) return;
    setSearching(true);
    try {
      setResults(await api.searchCities(q));
    } catch {
      setErr("City search is unavailable right now.");
    } finally {
      setSearching(false);
    }
  };

  const save = async () => {
    if (!dest) return setErr("Pick a destination.");
    if (!dates.length) return setErr("The end date is before the start date.");
    setSaving(true);
    setErr(null);
    try {
      const occasions = dates.map((_, i) => occ[i] ?? "casual");
      const input = { destination: dest, startDate: start, endDate: end, occasions };
      const t = existing ? await api.updateTrip(existing.id, input) : await api.createTrip(input);
      const built = await api.buildCapsule(t.id);
      onSaved(built.trip);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save the trip.");
    } finally {
      setSaving(false);
    }
  };

  const label = "hud mb-1.5 block text-ink-2";
  return (
    <div className="space-y-7">
      <section>
        <p className={label}>Destination</p>
        {dest ? (
          <div className="flex items-center justify-between gap-3 border-b border-line py-1">
            <span className="text-[15px] text-ink">{dest.name}</span>
            <Button size="sm" variant="ghost" onClick={() => setDest(null)}>
              Change
            </Button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void search();
            }}
            className="space-y-2"
          >
            <div className="flex gap-2">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Montreal, New York, London" aria-label="Destination city" className={fieldClass} />
              <Button type="submit" variant="secondary" loading={searching}>
                Search
              </Button>
            </div>
            {results.length > 0 && (
              <ul className="border-y border-line">
                {results.map((r) => (
                  <li key={`${r.lat},${r.lon}`} className="border-b border-line last:border-b-0">
                    <button
                      type="button"
                      onClick={() => {
                        setDest(r);
                        setResults([]);
                      }}
                      className="block min-h-12 w-full px-1 py-3 text-left text-[15px] text-ink-2 transition-colors duration-[var(--dur-quick)] hover:bg-surface-2 hover:text-ink"
                    >
                      {r.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </form>
        )}
      </section>

      <section className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className={label}>From</span>
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={cn(fieldClass, "mono")} />
        </label>
        <label className="block">
          <span className={label}>To</span>
          <input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} className={cn(fieldClass, "mono")} />
        </label>
      </section>

      {dates.length > 0 && (
        <section>
          <p className={label}>What is each day for?</p>
          <ul className="border-y border-line">
            {dates.map((d, i) => (
              <li key={d} className="flex items-center justify-between gap-3 border-b border-line py-1.5 last:border-b-0">
                <span className="mono text-[13px] text-ink-2">{shortDate(d)}</span>
                <select
                  value={occ[i] ?? "casual"}
                  onChange={(e) =>
                    setOcc((o) => {
                      const next = dates.map((_, j) => o[j] ?? "casual");
                      next[i] = e.target.value;
                      return next;
                    })
                  }
                  className={inputClass("w-auto min-h-11 text-small")}
                  aria-label={`Occasion for ${d}`}
                >
                  {OCCASION_OPTIONS.map((o) => (
                    <option key={o} value={o}>
                      {OCCASION_LABEL[o]}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        </section>
      )}

      {err && (
        <p role="alert" className="text-small text-danger">
          {err}
        </p>
      )}
      <Button block loading={saving} onClick={save}>
        {existing ? "Save and rebuild capsule" : "Build my capsule"}
      </Button>
    </div>
  );
}

function TripDetail({
  trip,
  wardrobe,
  onClose,
  onUpdate,
  onEdit,
  onDelete,
}: {
  trip: TripDTO | null;
  wardrobe: WardrobeLite[];
  onClose: () => void;
  onUpdate: (t: TripDTO) => void;
  onEdit: (t: TripDTO) => void;
  onDelete: (id: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const byId = useMemo(() => new Map(wardrobe.map((w) => [w.id, w])), [wardrobe]);

  const togglePacked = async (key: string) => {
    if (!trip) return;
    const packed = trip.packed.includes(key) ? trip.packed.filter((k) => k !== key) : [...trip.packed, key];
    onUpdate({ ...trip, packed }); // optimistic
    try {
      onUpdate(await api.updateTrip(trip.id, { packed }));
    } catch {
      onUpdate(trip);
    }
  };

  const rebuild = async () => {
    if (!trip) return;
    setBusy("build");
    setErr(null);
    try {
      const r = await api.buildCapsule(trip.id);
      onUpdate(r.trip);
      if (r.uncovered.length) setErr(`Nothing in your wardrobe suits ${r.uncovered.map((d) => shortDate(d)).join(", ")}.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't build the capsule.");
    } finally {
      setBusy(null);
    }
  };

  const items = (ids: string[]) => ids.map((id) => byId.get(id)).filter((x): x is WardrobeLite => !!x);
  const plan = trip?.plan ?? null;
  const capsule = plan ? items(plan.itemIds) : [];
  const essentials = essentialsFor(plan);
  const checklist = plan ? [...items(plan.itemIds).map((i) => ({ key: i.id, label: i.name || i.category })), ...essentials] : [];
  const packedCount = trip ? checklist.filter((c) => trip.packed.includes(c.key)).length : 0;

  return (
    <Sheet open={!!trip} onClose={onClose} title={trip ? city(trip.destination.name) : undefined} description={trip ? dateRange(trip.startDate, trip.endDate) : undefined} side="right" className="md:w-[min(720px,100vw)]!">
      {trip && (
        <div className="space-y-10 pt-1">
          {!plan ? (
            <div className="space-y-4 py-6">
              <p className="text-small text-ink-2">No capsule yet. Build one from your wardrobe and the forecast.</p>
              <Button loading={busy === "build"} onClick={rebuild}>
                Build capsule
              </Button>
            </div>
          ) : (
            <>
              <section aria-labelledby="capsule-h">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 id="capsule-h" className="display m-0 text-heading text-ink">
                    {plural(plan.itemIds.length, "piece")}
                  </h3>
                  <span className="mono text-[12px] text-ink-3">{plural(plan.days.length, "day")}</span>
                </div>
                {plan.notes && <p className="mt-2 text-small text-ink-2">{plan.notes}</p>}
                <Stage className="mt-4 h-[220px] md:h-[260px]" label={<HudLabel>Capsule</HudLabel>} meta={<span className="mono text-[11px] text-ink-2">{city(trip.destination.name)}</span>}>
                  <ol aria-hidden className="absolute inset-x-4 bottom-[12%] top-[22%] flex items-end justify-center gap-2 [container-type:size]">
                    {capsule.map((it, k) => (
                      <li key={it.id} className="relative max-w-[min(24%,70cqh)] flex-1">
                        <FloatingProduct className="w-full" ratio="3/4" lift={4}>
                          {garmentImage(it, "p-0 object-bottom") ?? <span className="block size-full rounded-pin" style={{ background: it.colors[0]?.hex }} />}
                        </FloatingProduct>
                        <PinMark n={k + 1} size={20} className="absolute left-0 top-0 text-[11px]" />
                      </li>
                    ))}
                  </ol>
                </Stage>
                <ol aria-label="In the capsule" className="mt-3 grid grid-cols-1 border-t border-line sm:grid-cols-2 sm:gap-x-6">
                  {capsule.map((it, k) => (
                    <li key={it.id} className="flex min-h-11 items-center gap-3 border-b border-line py-2">
                      <PinMark n={k + 1} tone="ui" size={20} className="text-[11px]" />
                      <span className="min-w-0 truncate text-small text-ink">{it.name || it.category}</span>
                    </li>
                  ))}
                </ol>
              </section>

              <section aria-labelledby="days-h">
                <HudLabel as="h3" id="days-h" tone="ink">
                  Day by day
                </HudLabel>
                <ol className="mt-3 border-t border-line">
                  {plan.days.map((d, n) => {
                    const [weather, ...rest] = d.note?.split(" · ") ?? [];
                    const dayItems = items(d.itemIds);
                    return (
                      <li key={d.date} className="grid gap-x-6 gap-y-3 border-b border-line py-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
                        <div>
                          <p className="display m-0 text-[22px] leading-none text-ink">{shortDate(d.date)}</p>
                          <p className="hud m-0 mt-2">
                            {String(n + 1).padStart(2, "0")} {OCCASION_LABEL[d.occasion] ?? d.occasion}
                          </p>
                          {weather && <p className="mono m-0 mt-1 text-[12px] text-ink-2">{weather}</p>}
                        </div>
                        <div className="min-w-0">
                          {dayItems.length ? (
                            <LookOnHook items={dayItems} numbers={dayItems.map((it) => capsule.indexOf(it) + 1)} size="sm" />
                          ) : (
                            <p className="m-0 text-small text-danger">Nothing in the capsule suits this day.</p>
                          )}
                          {rest.length > 0 && <p className="m-0 mt-2 text-[13px] text-ink-2">{rest.join(". ")}</p>}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>

              <section aria-labelledby="packing-h">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 id="packing-h" className="display m-0 text-heading text-ink">
                    Packing list
                  </h3>
                  <span className="mono text-[12px] text-ink-2" aria-live="polite">
                    {packedCount} of {checklist.length} packed
                  </span>
                </div>
                <PackMeter value={packedCount} max={checklist.length} className="mt-3" />
                <ul className="mt-2">
                  {checklist.map((c) => {
                    const on = trip.packed.includes(c.key);
                    const num = capsule.findIndex((it) => it.id === c.key);
                    return (
                      <li key={c.key} className="border-b border-line last:border-b-0">
                        <label className="flex min-h-12 cursor-pointer items-center gap-3 py-2 active:opacity-80">
                          <span className="relative grid size-6 shrink-0 place-items-center">
                            <input
                              type="checkbox"
                              checked={on}
                              onChange={() => togglePacked(c.key)}
                              className="peer absolute inset-0 m-0 cursor-pointer appearance-none rounded-pin border-[1.5px] border-control transition-colors duration-[var(--dur-quick)] checked:border-primary checked:bg-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                            />
                            <CheckIcon size={16} strokeWidth={2} className="pointer-events-none relative text-on-primary opacity-0 transition-opacity duration-[var(--dur-quick)] peer-checked:opacity-100" />
                          </span>
                          <span className={cn("min-w-0 flex-1 text-[15px] transition-colors duration-[var(--dur-quick)]", on ? "text-ink-3 line-through decoration-ink-3" : "text-ink")}>{c.label}</span>
                          {num >= 0 && <span aria-hidden className="mono text-[11px] text-ink-3">{String(num + 1).padStart(2, "0")}</span>}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </section>
            </>
          )}

          {err && (
            <p role="alert" className="text-small text-danger">
              {err}
            </p>
          )}
          {busy === "build" && (
            <p className="flex items-center gap-2 text-small text-ink-2">
              <Spinner size={16} /> Checking the forecast
            </p>
          )}
          <div className="flex flex-wrap gap-2 border-t border-line pt-5">
            {plan && (
              <Button size="sm" variant="secondary" loading={busy === "build"} onClick={rebuild}>
                Rebuild capsule
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => onEdit(trip)}>
              Edit trip
            </Button>
            <Button
              size="sm"
              variant="danger"
              loading={busy === "delete"}
              onClick={async () => {
                if (!window.confirm(`Delete the ${city(trip.destination.name)} trip?`)) return;
                setBusy("delete");
                try {
                  await api.deleteTrip(trip.id);
                  onDelete(trip.id);
                } finally {
                  setBusy(null);
                }
              }}
            >
              Delete trip
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
