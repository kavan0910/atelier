"use client";
import { useState, useSyncExternalStore } from "react";
import type { Measurements } from "@/lib/db/schema";
import { cn } from "@/components/ui/cn";
import { Unit, inputClass } from "./field";
import { MEASURE_FIELDS, fromDisplay, heightFeetInches, toDisplay, unitLabel, CM_PER_IN, type MeasureField, type MeasureKey, type UnitSystem } from "./measurements";

const UNIT_KEY = "atelier.units";

const listeners = new Set<() => void>();
const unitStore = {
  subscribe(cb: () => void) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
  get(): UnitSystem {
    try {
      return localStorage.getItem(UNIT_KEY) === "imperial" ? "imperial" : "metric";
    } catch {
      return "metric";
    }
  },
  set(u: UnitSystem) {
    try {
      localStorage.setItem(UNIT_KEY, u);
    } catch {}
    listeners.forEach((l) => l());
  },
};

/** Preferred display units, remembered per browser. */
export function useUnits(): [UnitSystem, (u: UnitSystem) => void] {
  const u = useSyncExternalStore(unitStore.subscribe, unitStore.get, () => "metric" as const);
  return [u, unitStore.set];
}

export function UnitToggle({ units, onChange }: { units: UnitSystem; onChange: (u: UnitSystem) => void }) {
  return (
    <div role="radiogroup" aria-label="Units" className="inline-flex rounded-control border border-control p-0.5">
      {(["metric", "imperial"] as const).map((u) => (
        <button
          key={u}
          type="button"
          role="radio"
          aria-checked={units === u}
          onClick={() => onChange(u)}
          className={cn(
            "mono min-h-10 rounded-[4px] px-3 text-[12px] transition-[background-color,color] duration-[var(--dur-quick)] ease-[var(--ease)]",
            units === u ? "bg-inverse text-on-inverse" : "text-ink-2 hover:text-ink",
          )}
        >
          {u === "metric" ? "cm, kg" : "in, ft, lb"}
        </button>
      ))}
    </div>
  );
}

const inputCls = cn(inputClass, "mono pr-11 text-[1.0625rem]");

/**
 * Measurement inputs (mono figures, unit in the right edge). Values are always stored metric (cm/kg); the toggle only changes display.
 * Inputs are uncontrolled and re-keyed on unit change so typing is never fought by formatting.
 */
export function MeasurementFields({
  value,
  onChange,
  onFocusField,
  activeField,
  fields = MEASURE_FIELDS,
  className,
}: {
  value: Measurements;
  onChange: (m: Measurements) => void;
  onFocusField?: (k: MeasureKey) => void;
  activeField?: MeasureKey;
  fields?: MeasureField[];
  className?: string;
}) {
  const [units, setUnits] = useUnits();
  const set = (k: MeasureKey, v: number | undefined) => {
    const next = { ...value };
    if (v == null) delete next[k];
    else next[k] = v;
    onChange(next);
  };

  return (
    <div className={className}>
      <div className="mb-5 flex items-center justify-between gap-3">
        <span className="hud">Units</span>
        <UnitToggle units={units} onChange={setUnits} />
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-4">
        {fields.map((f) => {
          const id = `m-${f.key}`;
          const active = activeField === f.key;
          return (
            <div key={f.key + units} className={cn(f.kind === "height" && "col-span-2 sm:col-span-1")}>
              <label htmlFor={id} className={cn("mb-1.5 flex items-center gap-2 text-small transition-colors duration-150", active ? "text-ink" : "text-ink-2")}>
                {active && <span aria-hidden className="size-1.5 bg-ink" />}
                {f.label}
              </label>
              {f.kind === "height" && units === "imperial" ? (
                <HeightImperial id={id} cm={value.heightCm} onChange={(v) => set(f.key, v)} onFocus={() => onFocusField?.(f.key)} />
              ) : (
                <div className="relative">
                  <input
                    id={id}
                    inputMode="decimal"
                    autoComplete="off"
                    defaultValue={toDisplay(f, value[f.key], units)}
                    placeholder=""
                    onFocus={() => onFocusField?.(f.key)}
                    onChange={(e) => set(f.key, fromDisplay(f, e.target.value, units))}
                    className={inputCls}
                  />
                  <Unit>{unitLabel(f, units)}</Unit>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function HeightImperial({ id, cm, onChange, onFocus }: { id: string; cm?: number; onChange: (v: number | undefined) => void; onFocus: () => void }) {
  const init = heightFeetInches(cm);
  const [ft, setFt] = useState(init.ft);
  const [inch, setInch] = useState(init.inch);
  const update = (f: string, i: string) => {
    setFt(f);
    setInch(i);
    const total = Number(f || 0) * 12 + Number(i || 0);
    const v = Math.round(total * CM_PER_IN * 10) / 10;
    onChange(Number.isFinite(v) && v >= 90 && v <= 250 ? v : undefined);
  };
  return (
    <div className="grid grid-cols-2 gap-2">
      <div className="relative">
        <input id={id} inputMode="numeric" value={ft} placeholder="5" onFocus={onFocus} onChange={(e) => update(e.target.value, inch)} className={inputCls} aria-label="Feet" />
        <Unit>ft</Unit>
      </div>
      <div className="relative">
        <input inputMode="numeric" value={inch} placeholder="9" onFocus={onFocus} onChange={(e) => update(ft, e.target.value)} className={inputCls} aria-label="Inches" />
        <Unit>in</Unit>
      </div>
    </div>
  );
}
