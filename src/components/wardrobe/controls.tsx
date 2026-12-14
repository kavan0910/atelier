import type { ReactNode } from "react";
import { cn, inputClass } from "@/components/ui";

/**
 * Plain form controls for the wardrobe screens, in the studio voice: surface inputs with a control border that
 * turns ink on hover and focus; labels are the HUD voice and always visible (never placeholder-only).
 */
export const fieldCls = inputClass("min-h-11 h-11");

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <span className="hud text-ink-2">{label}</span>
      {children}
      {hint && <span className="text-[12px] text-ink-3">{hint}</span>}
    </label>
  );
}

/** A section label inside a sheet or panel: HUD voice, no outline. */
export function SectionLabel({ children, as: Tag = "h3", className }: { children: ReactNode; as?: "h2" | "h3" | "p"; className?: string }) {
  return <Tag className={cn("hud m-0 text-ink-2", className)}>{children}</Tag>;
}

/**
 * Segmented choice (radiogroup). A hairline track; the chosen segment is the inverse fill (black by day, white at
 * night), so the state never relies on hue.
 *   <Segmented label="Save to" value={v} onChange={setV} options={[["owned", "Wardrobe"], ["wishlist", "Wishlist"]]} />
 */
export function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
  disabled,
  className,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: readonly (readonly [T, ReactNode])[];
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("inline-grid auto-cols-fr grid-flow-col gap-0.5 rounded-control border border-control p-0.5", className)}>
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          disabled={disabled}
          onClick={() => onChange(v)}
          className={cn(
            "inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-[4px] px-3.5 text-small font-medium",
            "transition-[background-color,color,transform] duration-[var(--dur-quick)] ease-[var(--ease)] active:scale-[0.97] active:duration-75 disabled:opacity-45",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
            value === v ? "bg-inverse text-on-inverse" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
