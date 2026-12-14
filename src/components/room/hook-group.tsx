import { Children, type ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { PinMark } from "@/components/studio/pin";

/**
 * @deprecated A look is now pins + a PinList (see "@/components/studio"). Kept with the same props.
 *
 * HookGroup: a look as a numbered set. A HUD label with the look's name, then the pieces side by side, each with
 * the square numbered pin in its corner (the same numbers a PinList would use).
 *
 *   <HookGroup label="Elevated" selected>
 *     <HangerCard size="sm" name="Linen shirt" src={a} />
 *     <HangerCard size="sm" name="Navy chinos" src={b} />
 *   </HookGroup>
 */
export function HookGroup({
  n,
  label,
  selected,
  children,
  className,
  "aria-label": ariaLabel,
}: {
  n?: number;
  label?: ReactNode;
  selected?: boolean;
  children: ReactNode;
  className?: string;
  "aria-label"?: string;
}) {
  const items = Children.toArray(children);
  const count = Math.max(1, items.length);
  return (
    <div role="group" aria-label={ariaLabel ?? (typeof label === "string" ? `${label} look` : n != null ? `Look ${n}` : undefined)} className={cn("relative", className)}>
      {label && (
        <div className="mb-2 flex items-center gap-2">
          <span className={cn("hud", selected && "text-ink")}>{label}</span>
          <span aria-hidden className="h-px flex-1 bg-line" />
          <span aria-hidden className="mono text-[11px] text-ink-3">{String(count).padStart(2, "0")}</span>
        </div>
      )}
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
        {items.map((child, i) => (
          <div key={i} className="relative">
            {child}
            <PinMark n={i + 1} tone="ui" size={20} selected={selected} className="pointer-events-none absolute right-1.5 top-1.5 text-[11px]" />
          </div>
        ))}
      </div>
    </div>
  );
}
