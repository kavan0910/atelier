"use client";
import type { BodyFrame } from "@/lib/db/schema";
import { Chip } from "@/components/ui/chip";
import { cn } from "@/components/ui/cn";
import { PlusIcon } from "@/components/room/icons";
import type { AppearanceState } from "./types";

export const SKIN_TONES = ["#F6DCC4", "#EBC3A0", "#D9A47C", "#C1875D", "#A0663F", "#7E4B2C", "#5E3720", "#3F2516"];
export const HAIR_COLORS = ["#121110", "#3B2A20", "#6A4A32", "#A0703F", "#D2B07A", "#8A8580", "#E8E2D8", "#7A2E2A"];
export const HAIR_STYLES = [
  { id: "buzz", label: "Buzz" },
  { id: "short", label: "Short" },
  { id: "medium", label: "Medium" },
  { id: "long", label: "Long" },
  { id: "curly", label: "Curly" },
  { id: "bun", label: "Bun" },
  { id: "bald", label: "Bald" },
];
const FRAMES: { id: BodyFrame; label: string }[] = [
  { id: "masculine", label: "Masculine" },
  { id: "neutral", label: "Neutral" },
  { id: "feminine", label: "Feminine" },
];

function Swatches({ label, colors, value, onChange }: { label: string; colors: string[]; value: string | null; onChange: (c: string) => void }) {
  return (
    <fieldset>
      <legend className="mb-2.5 text-small text-ink-2">{label}</legend>
      <div className="flex flex-wrap gap-1">
        {colors.map((c) => {
          const on = value?.toLowerCase() === c.toLowerCase();
          return (
            <button
              key={c}
              type="button"
              aria-label={`${label} ${c}`}
              aria-pressed={on}
              onClick={() => onChange(c)}
              className="group/sw grid size-11 place-items-center rounded-control"
            >
              <span
                aria-hidden
                className={cn(
                  "size-8 rounded-pin ring-1 ring-line-strong transition-[transform,box-shadow] duration-[var(--dur-press)] ease-[var(--ease)] group-active/sw:scale-95",
                  on && "ring-2 ring-ink ring-offset-[3px] ring-offset-canvas",
                )}
                style={{ background: c }}
              />
            </button>
          );
        })}
        <label className="relative grid size-11 cursor-pointer place-items-center rounded-control text-ink-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink has-[:focus-visible]:outline" title="Custom colour">
          <span aria-hidden className="grid size-8 place-items-center rounded-pin border border-dashed border-control transition-colors hover:border-ink">
            <PlusIcon size={16} />
          </span>
          <input type="color" aria-label={`Custom ${label.toLowerCase()}`} value={value ?? colors[0]} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" />
        </label>
      </div>
    </fieldset>
  );
}

export function AppearancePickers({ value, onChange, className }: { value: AppearanceState; onChange: (v: AppearanceState) => void; className?: string }) {
  return (
    <div className={cn("space-y-6", className)}>
      <fieldset>
        <legend className="mb-2.5 text-small text-ink-2">Body frame</legend>
        <div className="flex flex-wrap gap-2">
          {FRAMES.map((f) => (
            <Chip key={f.id} selected={value.bodyFrame === f.id} onClick={() => onChange({ ...value, bodyFrame: f.id })}>
              {f.label}
            </Chip>
          ))}
        </div>
      </fieldset>
      <Swatches label="Skin tone" colors={SKIN_TONES} value={value.skinTone} onChange={(skinTone) => onChange({ ...value, skinTone })} />
      <Swatches label="Hair colour" colors={HAIR_COLORS} value={value.hairColor} onChange={(hairColor) => onChange({ ...value, hairColor })} />
      <fieldset>
        <legend className="mb-2.5 text-small text-ink-2">Hair style</legend>
        <div className="flex flex-wrap gap-2">
          {HAIR_STYLES.map((h) => (
            <Chip key={h.id} selected={value.hairStyle === h.id} onClick={() => onChange({ ...value, hairStyle: h.id })}>
              {h.label}
            </Chip>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
