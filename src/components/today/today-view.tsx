"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HudLabel, Stage } from "@/components/studio";
import { ChevronIcon, PlanIcon, PlusIcon, RefreshIcon } from "@/components/room/icons";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/components/ui/cn";
import type { LooksBatchDTO } from "@/lib/stylist/dto";
import { wmoLabel } from "@/lib/weather/describe";
import type { GeoPlace, WeatherReport } from "@/lib/weather/types";
import { MOVED_KM, distanceKm, type TodayLocation } from "@/lib/weather/location-pref";
import { climateFrom, seasonFor, weatherScent, type FragranceEntry } from "@/lib/fragrance/core";
import {
  fetchHomeWeather,
  fetchLatestBatch,
  fetchWeatherAt,
  generateLooks,
  geoPermission,
  getPosition,
  saveTodayLocation,
  localToday,
  reshuffleLooks,
  sendFeedback,
  type FeedbackKind,
} from "./api";
import { LookPanel } from "./look-panel";
import { placeLook } from "./look-figure";
import { Runway, type RunwayLook } from "./runway";
import { OccasionPicker } from "./occasion-picker";
import { ReasonSheet } from "./reason-sheet";
import { LocationSheet } from "./location-sheet";
import { MirrorCheck } from "@/components/mirror/mirror-check";

const LOCATION_KEY = "atelier.today.location";
const MIN_ITEMS = 3;

type WeatherState = "loading" | "ready" | "needs-location" | "error";

/** A city picked before the choice was saved on the account (kept in this browser only). */
function readLegacyPlace(): GeoPlace | null {
  try {
    const raw = localStorage.getItem(LOCATION_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as GeoPlace;
    return Number.isFinite(p.lat) && Number.isFinite(p.lon) ? p : null;
  } catch {
    return null;
  }
}

type WeatherOutcome = { report: WeatherReport | null; needsLocation?: boolean };

const fail = (e: unknown): WeatherOutcome => ({ report: null, needsLocation: Boolean((e as { needsLocation?: boolean }).needsLocation) });

/** Weather for a fixed place. Never throws. */
async function weatherAt(p: GeoPlace): Promise<WeatherOutcome> {
  try {
    return { report: await fetchWeatherAt(p) };
  } catch (e) {
    return fail(e);
  }
}

/** Weather where the device is now (asks for access if `prompt`), or null when there's no fix. */
async function weatherHere(prompt: boolean): Promise<WeatherOutcome | null> {
  if (!prompt && (await geoPermission()) !== "granted") return null;
  try {
    return { report: await fetchWeatherAt(await getPosition()) };
  } catch {
    return null;
  }
}

/** The profile's home city. Never throws. */
async function homeWeather(): Promise<WeatherOutcome> {
  try {
    return { report: await fetchHomeWeather() };
  } catch (e) {
    return fail(e);
  }
}

function defaultOccasion(d = new Date()): string {
  const day = d.getDay();
  return day === 0 || day === 6 ? "Casual" : "Office";
}

export type TodayViewProps = {
  ownedCount: number;
  initialBatch: LooksBatchDTO | null;
  /** From the calendar (Phase 3): today's occasion to dress for and the event that set it. */
  calendar?: { date: string; primaryOccasion: string | null; primaryEvent: { title: string; startsAt: number; allDay: boolean } | null; attendeeCount: number } | null;
  /** Where Today's weather comes from, saved on the account (null = not chosen yet). */
  savedLocation?: TodayLocation | null;
  /** Perfumes you own: Today suggests one for the weather and occasion. */
  fragrances?: FragranceEntry[];
};

export function TodayView({ ownedCount, initialBatch, calendar, savedLocation = null, fragrances = [] }: TodayViewProps) {
  const [today] = useState(() => localToday());
  const usableInitial = initialBatch && initialBatch.context.date === today ? initialBatch : null;

  const [occasion, setOccasion] = useState<string>(
    () => usableInitial?.context.occasion ?? (calendar?.date === today ? calendar.primaryOccasion : null) ?? defaultOccasion(),
  );
  const [batch, setBatch] = useState<LooksBatchDTO | null>(usableInitial);
  const [active, setActive] = useState(0);
  const [composing, setComposing] = useState(false);
  /** A quick draft is showing while the stylist's looks for this occasion are composed. */
  const [refining, setRefining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<WeatherReport | null>(null);
  const [weatherState, setWeatherState] = useState<WeatherState>("loading");
  const [given, setGiven] = useState<Record<string, FeedbackKind>>({});
  const [busyLook, setBusyLook] = useState<string | null>(null);
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [locationOpen, setLocationOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const reqId = useRef(0);
  const pref = useRef<TodayLocation | null>(savedLocation);
  const remember = useCallback((loc: TodayLocation) => {
    pref.current = loc;
    void saveTodayLocation(loc).catch(() => {});
    try {
      localStorage.removeItem(LOCATION_KEY); // the account copy replaces the old per-browser one
    } catch {
      /* storage blocked */
    }
  }, []);
  const tooFew = ownedCount < MIN_ITEMS;
  const [pin, setPin] = useState<number | null>(null);

  const looks = useMemo(() => batch?.looks ?? [], [batch]);
  const index = Math.min(active, Math.max(0, looks.length - 1));
  const current = looks[index];

  const flash = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 3200);
  }, []);

  const resetView = useCallback(() => {
    setActive(0);
    setPin(null);
    setGiven({});
  }, []);

  const compose = useCallback(
    async (occ: string, rep: WeatherReport | null) => {
      if (tooFew) return;
      const id = ++reqId.current;
      setRefining(false);
      setComposing(true);
      setError(null);
      try {
        // prefetch: the server then composes a few other likely occasions in the background, so switching is instant.
        const b = await generateLooks({ date: today, occasion: occ, location: rep?.location, weather: rep?.forDressing, prefetch: true });
        if (id !== reqId.current) return;
        setBatch(b);
        resetView();
      } catch (e) {
        if (id === reqId.current) setError(e instanceof Error ? e.message : "Check your connection and try again.");
      } finally {
        if (id === reqId.current) setComposing(false);
      }
    },
    [today, tooFew, resetView],
  );

  const applyWeather = useCallback((outcome: WeatherOutcome): WeatherReport | null => {
    if (outcome.report) {
      setReport(outcome.report);
      setWeatherState("ready");
      return outcome.report;
    }
    setWeatherState(outcome.needsLocation ? "needs-location" : "error");
    return null;
  }, []);

  /**
   * Using the device's location: re-check quietly (only if access is already granted) and move the weather when
   * you've moved more than MOVED_KM from the last place found. Returns the new report, or null when nothing changed.
   */
  const recheckDevice = useCallback(async (): Promise<WeatherReport | null> => {
    const loc = pref.current;
    if (loc?.mode !== "device") return null;
    const here = await weatherHere(false);
    const r = here?.report;
    if (!r) return null;
    if (loc.last && distanceKm(loc.last, r.location) < MOVED_KM) return null;
    remember({ mode: "device", last: r.location });
    applyWeather(here);
    return r;
  }, [applyWeather, remember]);

  // Mount: weather first (the stylist dresses for it), then compose unless today's batch is already here.
  useEffect(() => {
    let cancelled = false;
    const start = async (): Promise<WeatherReport | null> => {
      let loc = pref.current;
      if (!loc) {
        // A city picked in this browser before the choice moved to the account: keep it and move it over.
        const legacy = readLegacyPlace();
        if (legacy) {
          loc = { mode: "place", place: legacy };
          remember(loc);
        }
      }
      if (loc?.mode === "place") return applyWeather(await weatherAt(loc.place));
      if (loc?.mode === "device") {
        // Open on the last place found straight away; the quiet re-check moves it if you've moved.
        if (loc.last) {
          const r = applyWeather(await weatherAt(loc.last));
          const moved = await recheckDevice();
          return moved ?? r;
        }
        const here = await weatherHere(false);
        if (here?.report) {
          remember({ mode: "device", last: here.report.location });
          return applyWeather(here);
        }
        return applyWeather(await homeWeather());
      }
      // Nothing chosen yet: try the device (this may ask once), else the home city.
      const here = await weatherHere(true);
      if (here?.report) {
        remember({ mode: "device", last: here.report.location });
        return applyWeather(here);
      }
      return applyWeather(await homeWeather());
    };
    void start().then((r) => {
      if (!cancelled && !usableInitial) void compose(occasion, r);
    });
    // Coming back to the app (switching tabs or apps): follow the device if you're using its location.
    let lastCheck = Date.now();
    const onVisible = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastCheck < 5 * 60_000) return;
      lastCheck = Date.now();
      void recheckDevice();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
    // Run once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const goTo = (idx: number) => {
    setActive(idx);
    setPin(null);
  };

  const changeOccasion = async (occ: string) => {
    if (occ.toLowerCase() === occasion.toLowerCase() && batch) return;
    setOccasion(occ);
    if (tooFew) return;
    const id = ++reqId.current;
    setRefining(false);
    setComposing(true);
    setError(null);
    const show = (b: LooksBatchDTO) => {
      setBatch(b);
      resetView();
    };
    try {
      // Already composed today (often in the background): instant.
      const existing = await fetchLatestBatch(today, occ);
      if (id !== reqId.current) return;
      if (existing?.looks.length && !existing.draft) {
        show(existing);
        setComposing(false);
        return;
      }
      // Not yet: a quick draft straight away, then the stylist's looks replace it when they're ready.
      if (existing?.looks.length) show(existing);
      else {
        const draft = await generateLooks({ date: today, occasion: occ, location: report?.location, weather: report?.forDressing, quick: true }).catch(() => null);
        if (id !== reqId.current) return;
        if (draft?.looks.length) show(draft);
      }
    } catch {
      /* fall through to the full compose */
    }
    if (id !== reqId.current) return;
    setComposing(false);
    setRefining(true);
    try {
      const b = await generateLooks({ date: today, occasion: occ, location: report?.location, weather: report?.forDressing });
      if (id !== reqId.current) return;
      show(b);
    } catch (e) {
      if (id === reqId.current && !batch) setError(e instanceof Error ? e.message : "Check your connection and try again.");
    } finally {
      if (id === reqId.current) setRefining(false);
    }
  };

  const pickPlace = async (p: GeoPlace | "device") => {
    setLocationOpen(false);
    setWeatherState("loading");
    let r: WeatherReport | null;
    if (p === "device") {
      // "Use my location" may ask for access; if there's no fix, keep the last place (or the home city).
      const here = await weatherHere(true);
      if (here?.report) {
        remember({ mode: "device", last: here.report.location });
        r = applyWeather(here);
      } else {
        const last = pref.current?.mode === "device" ? pref.current.last : pref.current?.mode === "place" ? pref.current.place : null;
        r = applyWeather(last ? await weatherAt(last) : await homeWeather());
        flash("Couldn't get your location. Check that location access is allowed for this site.");
      }
    } else {
      remember({ mode: "place", place: p });
      r = applyWeather(await weatherAt(p));
    }
    if (r) void compose(occasion, r);
  };

  const reshuffle = async () => {
    if (!batch?.batchId) return void compose(occasion, report);
    // Looks dismissed without any feedback count as gentle skips.
    for (const l of looks) if (!given[l.id]) void sendFeedback({ lookId: l.id, kind: "skip" }).catch(() => {});
    const id = ++reqId.current;
    setRefining(false);
    setComposing(true);
    setError(null);
    try {
      const b = await reshuffleLooks(batch.batchId, occasion);
      if (id !== reqId.current) return;
      setBatch(b);
      resetView();
    } catch (e) {
      if (id === reqId.current) setError(e instanceof Error ? e.message : "Check your connection and try again.");
    } finally {
      if (id === reqId.current) setComposing(false);
    }
  };

  const feedback = async (lookId: string, kind: FeedbackKind, reason?: string) => {
    if (kind === "down" && reason === undefined && given[lookId] !== "down") {
      setReasonFor(lookId);
      return;
    }
    const prev = given[lookId];
    setGiven((g) => ({ ...g, [lookId]: kind }));
    setBusyLook(lookId);
    try {
      await sendFeedback({ lookId, kind, reason: reason || undefined, date: kind === "wore" ? today : undefined });
      if (kind === "wore") flash("Logged as worn. Washable pieces moved to the laundry.");
      else if (kind === "up") flash("Noted. More looks like this one.");
      else if (kind === "down") flash("Noted. Fewer looks like this one.");
    } catch {
      setGiven((g) => {
        const next = { ...g };
        if (prev) next[lookId] = prev;
        else delete next[lookId];
        return next;
      });
      flash("Couldn't save that. Try again.");
    } finally {
      setBusyLook(null);
    }
  };

  // ── header ──
  const longDate = new Date(`${today}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const w = report?.current;
  const placeName = report?.location.name.split(",")[0];

  const insufficient = tooFew || batch?.status === "insufficient";
  const showLooks = !insufficient && looks.length > 0;

  // Each look as its combination of pieces (a flat lay with numbered pins). No try-on renders on Today.
  const runway: RunwayLook[] = looks.map((look) => ({ look, placed: placeLook(look.items, "lay") }));
  const centre = runway[index];

  const locationButton = (
    <Button variant="secondary" size="sm" onClick={() => setLocationOpen(true)} aria-haspopup="dialog" className="shrink-0">
      <span className="inline-flex items-center gap-1.5">
        {weatherState === "loading" ? "Locating" : placeName ?? (weatherState === "needs-location" ? "Set location" : "Weather off")}
        <ChevronIcon dir="down" size={14} className="text-ink-3" />
      </span>
    </Button>
  );

  const weatherText = (
    <div aria-live="polite">
      {w && report ? (
        <>
          <p className="text-small text-ink-2 md:text-body">
            <span className="text-ink">{longDate}.</span> {Math.round(w.tempC)}°C, {wmoLabel(w.code).toLowerCase()}
            {placeName && <> in {placeName}</>}.
          </p>
          <dl className="mono mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-3">
            <Fact term="Feels like" value={`${Math.round(w.feelsLikeC)}°C`} />
            <Fact term="Today" value={`${Math.round(report.forDressing.minC)} to ${Math.round(report.forDressing.maxC)}°C`} />
            <Fact term="Rain" value={`${report.forDressing.precipitationProb}%`} />
            <Fact term="Wind" value={`${Math.round(w.windKph)} km/h`} />
          </dl>
        </>
      ) : (
        <p className="text-small text-ink-2 md:text-body">
          <span className="text-ink">{longDate}.</span>{" "}
          {weatherState === "loading"
            ? "Checking the weather."
            : weatherState === "needs-location"
              ? "No location set, so the looks ignore the weather. Set a location to dress for it."
              : "The weather is unavailable, so the looks ignore it."}
        </p>
      )}
    </div>
  );

  // Scent for today: one of your perfumes, for today's weather (or the season) and the occasion.
  const scent = useMemo(() => {
    if (!fragrances.length) return null;
    const place = report?.location ?? null;
    const season = seasonFor(new Date(), place);
    const days = report ? [{ minC: report.forDressing.minC, maxC: report.forDressing.maxC, precipitationProb: report.forDressing.precipitationProb }] : [];
    return weatherScent(fragrances, climateFrom(days, season), occasion);
  }, [fragrances, report, occasion]);
  const scentLine = scent && (
    <p className="flex items-start gap-2 text-small text-ink-2" data-testid="scent-today">
      <span aria-hidden className="mt-px shrink-0 text-ink-3">✦</span>
      <span>
        Scent for today: <span className="text-ink">{scent.entry.name}</span>
        {scent.entry.brand && <> by {scent.entry.brand}</>}. {scent.why}
      </span>
    </p>
  );

  const calendarLine = calendar?.date === today && calendar.primaryEvent && (
    <p className="flex items-start gap-2 text-small text-ink-2">
      <PlanIcon size={18} aria-hidden className="mt-px shrink-0 text-ink-3" />
      <span>
        From your calendar: {calendar.primaryEvent.title}
        {!calendar.primaryEvent.allDay && `, ${new Date(calendar.primaryEvent.startsAt).toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit" })}`}.
        {calendar.attendeeCount > 0 && ` No repeats for the ${calendar.attendeeCount} ${calendar.attendeeCount === 1 ? "person" : "people"} you are seeing.`}
      </span>
    </p>
  );

  // The HUD readout on the stage.
  const hud: [string, string][] = [
    ["date", today],
    ["weather", w ? `${Math.round(w.tempC)}°C ${wmoLabel(w.code).toLowerCase()}` : "off"],
    ["occasion", occasion.toLowerCase().slice(0, 18)],
  ];

  const notice: React.ReactNode = refining ? (
    <p role="status" className="flex items-center gap-2.5 text-small text-ink-2">
      <Spinner size={14} />
      <span>Quick picks shown. Your stylist is refining them.</span>
    </p>
  ) : null;

  const panelExtra = (
    <>
      <Button variant="secondary" onClick={reshuffle} disabled={composing} icon={<RefreshIcon size={18} />}>
        Reshuffle
      </Button>
    </>
  );

  return (
    <main className="relative pb-12 md:px-6 md:pb-16 lg:px-10">
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-2 px-4 pt-3 md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-end md:gap-x-10 md:px-0 md:pt-6">
        <h1 className="display text-title text-ink">Today&rsquo;s looks</h1>
        <div className="col-span-2 row-start-2 flex flex-col gap-1.5 md:col-span-1 md:col-start-2 md:row-start-1 md:pb-1">
          {weatherText}
          {calendarLine}
          {scentLine}
        </div>
        <div className="col-start-2 row-start-1 md:col-start-3 md:pb-1">{locationButton}</div>
      </header>

      <OccasionPicker value={occasion} onChange={changeOccasion} disabled={composing} className="mt-3 px-4 md:mt-4 md:px-0" />

      {insufficient ? (
        <EmptyState message={batch?.message} tooFew={tooFew} />
      ) : (
        <>
          {error && !composing && (
            <div role="alert" className="mx-4 mt-4 flex flex-wrap items-center gap-3 border-y border-line py-3 text-small text-ink md:mx-0">
              <p className="min-w-0 flex-1">
                <span className="font-medium text-danger">Looks could not be composed.</span> {error}
              </p>
              <Button variant="secondary" size="sm" onClick={() => compose(occasion, report)}>
                Try again
              </Button>
            </div>
          )}

          <div className="mt-4 md:grid md:grid-cols-[minmax(0,1fr)_22rem] md:gap-8 lg:grid-cols-[minmax(0,1fr)_25rem] lg:gap-10">
            {showLooks ? (
              <Runway
                looks={runway}
                index={index}
                onIndex={goTo}
                pin={pin}
                onPin={setPin}
                composing={composing}
                meta={hud}
                notice={notice}
                className="max-md:rounded-none! h-[max(440px,calc(100dvh-340px))] md:h-[max(540px,calc(100dvh-232px))]"
              />
            ) : (
              <WaitingStage composing={composing} />
            )}

            {showLooks && current && centre && (
              <LookPanel
                look={current}
                placed={centre.placed}
                pin={pin}
                onPin={setPin}
                given={given[current.id]}
                busy={busyLook === current.id}
                onFeedback={(k) => feedback(current.id, k)}
                extra={panelExtra}
                notice={notice}
                className={cn(
                  // Phones: a sheet section rising over the bottom of the stage. Desktop: the side panel.
                  "relative z-10 -mt-4 rounded-t-[16px] bg-surface px-4 pb-6 pt-5 shadow-3",
                  "md:mt-0 md:h-[max(540px,calc(100dvh-232px))] md:rounded-none md:bg-transparent md:px-0 md:pb-0 md:pt-1 md:shadow-none",
                )}
              />
            )}
          </div>

          {current && !composing && (
            <div className="mx-4 mt-10 max-w-[40rem] border-t border-line pt-8 md:mx-0">
              <MirrorCheck itemIds={current.itemIds} occasion={occasion} weather={report?.forDressing} />
            </div>
          )}
        </>
      )}

      <ReasonSheet
        open={reasonFor != null}
        onClose={() => setReasonFor(null)}
        onSubmit={(reason) => {
          const id = reasonFor;
          setReasonFor(null);
          if (id) void feedback(id, "down", reason ?? "");
        }}
      />
      <LocationSheet
        open={locationOpen}
        current={report?.location}
        onClose={() => setLocationOpen(false)}
        onPick={(p) => void pickPlace(p)}
        onUseDevice={() => void pickPlace("device")}
      />

      <div
        aria-live="polite"
        className={cn(
          "pointer-events-none fixed inset-x-0 bottom-[calc(var(--nav-h)+env(safe-area-inset-bottom)+12px)] z-50 flex justify-center px-4 transition-[opacity,translate] duration-[var(--dur-move)] ease-[var(--ease)] motion-reduce:transition-opacity md:bottom-8",
          toast ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0",
        )}
      >
        {toast && <p className="rounded-control bg-inverse px-5 py-3 text-small text-on-inverse shadow-3">{toast}</p>}
      </div>
    </main>
  );
}

function Fact({ term, value }: { term: string; value: string }) {
  return (
    <div className="flex gap-1.5">
      <dt>{term}</dt>
      <dd className="text-ink">{value}</dd>
    </div>
  );
}

/** Before the first looks: three empty places on the stage while the stylist composes. */
function WaitingStage({ composing }: { composing: boolean }) {
  return (
    <Stage as="section" aria-label="Look stage" className="flex h-[max(440px,calc(100dvh-340px))] flex-col max-md:rounded-none! md:h-[max(540px,calc(100dvh-232px))]">
      <div className="flex flex-1 items-end justify-center gap-[6%] px-8 pb-24 pt-20">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            aria-hidden
            className={cn(
              "aspect-[3/4] rounded-[4px] border border-dashed border-line-strong motion-safe:animate-pulse",
              i === 1 ? "h-[80%]" : "hidden h-[62%] opacity-60 sm:block",
            )}
            style={{ animationDelay: `${i * 140}ms` }}
          />
        ))}
      </div>
      {composing && (
        <div role="status" className="absolute inset-x-0 bottom-10 flex items-center justify-center gap-3 text-body text-ink-2">
          <Spinner size={18} label="Composing looks" />
          <span>Composing three looks…</span>
        </div>
      )}
    </Stage>
  );
}

function EmptyState({ message, tooFew }: { message?: string; tooFew: boolean }) {
  return (
    <Stage as="section" aria-label="No looks yet" className="mt-4 flex min-h-[28rem] items-center px-6 py-16 max-md:rounded-none! md:px-16">
      <div className="max-w-[36rem]">
        <HudLabel>{tooFew ? "Not enough pieces yet" : "No looks today"}</HudLabel>
        <h2 className="display mt-3 text-heading text-ink md:text-title">
          {tooFew ? "Add a top, a bottom and shoes to get looks" : "Your available pieces don't make a look today"}
        </h2>
        <p className="mt-3 text-body text-ink-2">
          {message ?? "The stylist needs a top, a bottom and a pair of shoes to compose Safe, Elevated and Wildcard looks for the weather and the occasion."}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Button href="/add" icon={<PlusIcon size={18} />}>
            Add a piece
          </Button>
          {!tooFew && (
            <Button href="/wardrobe" variant="secondary">
              Open wardrobe
            </Button>
          )}
        </div>
      </div>
    </Stage>
  );
}
