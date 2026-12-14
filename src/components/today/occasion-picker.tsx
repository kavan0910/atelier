"use client";
import { useState } from "react";
import { cn } from "@/components/ui/cn";
import { Chip } from "@/components/ui/chip";
import { inputClass } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { PlusIcon } from "@/components/room/icons";

export const OCCASION_CHIPS = ["Office", "Casual", "Date", "Party", "Celebration", "Wedding", "Gym", "Travel"] as const;

/**
 * The occasion the looks are dressed for: plain chips (selected = inverse fill), and "Other" for a custom
 * occasion ("gallery opening"). The row scrolls sideways inside itself; the page never does.
 */
export function OccasionPicker({
  value,
  onChange,
  disabled,
  className,
}: {
  value: string;
  onChange: (occasion: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  const [custom, setCustom] = useState(false);
  const [draft, setDraft] = useState("");
  const isPreset = (OCCASION_CHIPS as readonly string[]).some((o) => o.toLowerCase() === value.toLowerCase());

  return (
    <div role="group" aria-label="Occasion" className={cn("no-scrollbar flex items-center gap-2 overflow-x-auto overscroll-x-contain py-1", className)}>
      {OCCASION_CHIPS.map((o) => (
        <Chip key={o} selected={value.toLowerCase() === o.toLowerCase()} disabled={disabled} onClick={() => onChange(o)}>
          {o}
        </Chip>
      ))}
      {!isPreset && value && !custom && (
        <Chip
          selected
          onClick={() => {
            setDraft(value);
            setCustom(true);
          }}
        >
          {value}
        </Chip>
      )}
      {custom ? (
        <form
          className="flex shrink-0 items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const v = draft.trim();
            if (v) onChange(v.slice(0, 80));
            setCustom(false);
          }}
        >
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => !draft.trim() && setCustom(false)}
            placeholder="e.g. gallery opening"
            maxLength={80}
            aria-label="Custom occasion"
            className={inputClass("w-52! min-h-11!")}
          />
          <Button type="submit" size="sm">
            Use
          </Button>
        </form>
      ) : (
        <Chip
          disabled={disabled}
          onClick={() => {
            setDraft("");
            setCustom(true);
          }}
          aria-label="Custom occasion"
        >
          <PlusIcon size={14} aria-hidden />
          Other
        </Chip>
      )}
    </div>
  );
}
