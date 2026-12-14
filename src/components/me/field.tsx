import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { inputClass as studioInput } from "@/components/ui/input";

/**
 * Plain inputs for login, onboarding and Me, built on the studio `inputClass()` (ui/input): 48px, 16px text,
 * control border, ink halo on focus. Figures are tabular.
 */
export const inputClass = studioInput("h-12 min-w-0 tabular-nums");

/** Label above (HUD voice), input below, optional mono unit inside the right edge, a hint underneath (aria-describedby). */
export function TextField({
  label,
  unit,
  hint,
  className,
  inputClassName,
  id: idProp,
  ...props
}: { label: ReactNode; unit?: string; hint?: ReactNode; inputClassName?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const auto = useId();
  const id = idProp ?? auto;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-small text-ink-2">
        {label}
      </label>
      <div className="relative">
        <input {...props} id={id} aria-describedby={hint ? `${id}-hint` : undefined} className={cn(inputClass, unit && "pr-12", inputClassName)} />
        {unit && <Unit>{unit}</Unit>}
      </div>
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-[13px] leading-snug text-ink-3">
          {hint}
        </p>
      )}
    </div>
  );
}

/** The mono unit set inside the right edge of an input ("cm", "days"). Decorative: the label carries the meaning. */
export function Unit({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden className="mono pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-[12px] text-ink-3">
      {children}
    </span>
  );
}

/** A switch (role="switch"). Off: control outline. On: ink track (primary), the knob slides across. */
export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="group/sw relative grid h-11 w-14 shrink-0 place-items-center disabled:opacity-45"
    >
      <span
        aria-hidden
        className={cn(
          "relative h-6 w-11 rounded-control border transition-colors duration-[var(--dur-quick)] ease-[var(--ease)]",
          on ? "border-primary bg-primary" : "border-control bg-surface group-hover/sw:border-ink",
        )}
      >
        <span
          className={cn(
            "absolute top-[3px] left-[3px] size-4 rounded-[3px] transition-transform duration-[var(--dur-move)] ease-[var(--ease)] group-active/sw:scale-90 motion-reduce:transition-none",
            on ? "translate-x-5 bg-on-primary" : "bg-ink-3",
          )}
        />
      </span>
    </button>
  );
}
