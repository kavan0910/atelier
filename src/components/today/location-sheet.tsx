"use client";
import { useEffect, useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { SearchIcon } from "@/components/room/icons";
import type { GeoPlace } from "@/lib/weather/types";
import { searchCities } from "./api";

/** Manual city override (Open-Meteo geocoding) and "use my current location". */
export function LocationSheet({
  open,
  onClose,
  onPick,
  onUseDevice,
  current,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (place: GeoPlace) => void;
  onUseDevice: () => void;
  current?: GeoPlace | null;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<GeoPlace[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) return;
    let cancelled = false;
    const t = setTimeout(() => {
      setBusy(true);
      searchCities(query)
        .then((r) => !cancelled && (setResults(r), setError(r.length ? null : "No cities match. Check the spelling.")))
        .catch(() => !cancelled && setError("City search is unavailable. Try again in a minute."))
        .finally(() => !cancelled && setBusy(false));
    }, 280);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  const shown = q.trim().length >= 2 ? results : [];

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Location for the weather"
      description={current ? `Now set to ${current.name.split(",")[0]}. Looks are chosen for its weather.` : "Looks are chosen for the weather where you are."}
    >
      <div className="relative">
        <SearchIcon size={18} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ivory-3" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search a city, e.g. Pune"
          aria-label="Search city"
          className="h-12 w-full rounded-full border border-seam-strong bg-wall-2 pl-11 pr-5 text-body text-ivory outline-none placeholder:text-ivory-3 focus-visible:border-brass"
        />
      </div>
      <div className="mt-3 min-h-10" aria-live="polite">
        {busy && <Spinner size={16} label="Searching" />}
        {!busy && error && q.trim().length >= 2 && <p className="text-small text-ivory-3">{error}</p>}
        <ul className="divide-y divide-seam">
          {shown.map((p) => (
            <li key={`${p.lat},${p.lon}`}>
              <button
                type="button"
                onClick={() => onPick(p)}
                className="-mx-2 flex min-h-12 w-[calc(100%+1rem)] items-baseline justify-between gap-3 rounded-[10px] px-2 py-3 text-left transition-colors duration-150 hover:bg-wall-2 active:bg-wall-2 focus-visible:outline-2 focus-visible:outline-brass"
              >
                <span className="text-body text-ivory">{p.name.split(",")[0]}</span>
                <span className="truncate text-small text-ivory-3">{p.name.split(",").slice(1).join(",").trim()}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <Button variant="secondary" block className="mt-4" onClick={onUseDevice}>
        Use my current location
      </Button>
    </Sheet>
  );
}
