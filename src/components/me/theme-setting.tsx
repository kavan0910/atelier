"use client";
import { cn } from "@/components/ui/cn";
import { CropCorners } from "@/components/studio";
import { setThemePref, useThemePref } from "@/components/shell/use-theme";
import type { ThemePref } from "@/components/shell/theme";

const OPTIONS: { id: ThemePref; label: string; hint: string }[] = [
  { id: "system", label: "System", hint: "Follows your device" },
  { id: "light", label: "Light", hint: "Always light" },
  { id: "dark", label: "Dark", hint: "Always dark" },
];

/** A tiny studio in the given light: the sweep, crop corners, a line of ink and a primary button. */
function Room({ theme, className }: { theme: "light" | "dark"; className?: string }) {
  return (
    <span data-theme={theme} aria-hidden className={cn("studio-stage absolute inset-0", className)}>
      <CropCorners inset={5} size={6} />
      <span className="absolute top-[14px] left-3 h-[5px] w-9 bg-ink" />
      <span className="absolute top-[24px] left-3 h-[3px] w-14 bg-ink-3" />
      <span className="absolute right-3 bottom-3 h-[9px] w-8 rounded-[2px] bg-primary" />
    </span>
  );
}

/**
 * Theme: System (default), Light or Dark. Stored per browser in a cookie and applied before first paint by the
 * root layout. Changing it crossfades the room.
 */
export function ThemeSetting() {
  const pref = useThemePref();
  return (
    <div role="radiogroup" aria-label="Theme" className="grid max-w-md grid-cols-3 gap-3">
      {OPTIONS.map((o) => {
        const on = pref === o.id;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            data-theme-option={o.id}
            onClick={() => setThemePref(o.id)}
            className={cn(
              "group flex min-h-11 flex-col items-stretch gap-2 rounded-panel border p-1.5 text-left transition-[border-color,box-shadow] duration-[var(--dur-quick)] ease-[var(--ease)]",
              on ? "border-ink shadow-[inset_0_0_0_1px_var(--ink)]" : "border-line-strong hover:border-control",
            )}
          >
            <span className="relative block h-16 overflow-hidden rounded-control ring-1 ring-line transition-transform duration-[var(--dur-press)] ease-[var(--ease)] group-active:scale-[0.97]">
              {o.id === "system" ? (
                <>
                  <Room theme="light" />
                  <Room theme="dark" className="[clip-path:polygon(100%_0,100%_100%,0_100%)]" />
                </>
              ) : (
                <Room theme={o.id} />
              )}
            </span>
            <span className="px-1 pb-0.5">
              <span className={cn("block text-small font-medium", on ? "text-ink" : "text-ink-2")}>{o.label}</span>
              <span className="block text-[12px] text-ink-3">{o.hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
