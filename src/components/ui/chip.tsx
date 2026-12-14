import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";

/**
 * <Chip selected={on} onClick={toggle} swatch="#1f2a44">Navy</Chip>
 * A plain filter / tag chip. Unselected: hairline outline, ink-2 text. Selected: solid ink (black by day, white
 * at night) with a check-free inverse fill, so the state never relies on hue. `swatch` adds a small colour square.
 * Renders a <button> with aria-pressed, unless `static` is set (then a <span>, e.g. a tag on a card).
 * Interactive chips have a 44px tall hit area.
 */
export function Chip({
  selected,
  swatch,
  static: isStatic,
  size = "md",
  className,
  children,
  ...rest
}: { selected?: boolean; swatch?: string; static?: boolean; size?: "sm" | "md"; children?: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const cls = cn(
    "relative inline-flex shrink-0 select-none items-center gap-2 whitespace-nowrap rounded-control border",
    "transition-[background-color,border-color,color,transform] duration-[var(--dur-quick)] ease-[var(--ease)]",
    size === "sm" ? "h-7 px-2.5 text-[12px]" : "h-9 px-3.5 text-sm",
    selected ? "border-inverse bg-inverse text-on-inverse" : "border-control text-ink-2",
    // Invisible hit area grows the button to 44px tall: 36 + 2*4 for md, 28 + 2*8 for sm.
    !isStatic && "before:absolute before:inset-x-0 before:content-[''] active:scale-[0.96] active:duration-75",
    !isStatic && (size === "sm" ? "before:-inset-y-2" : "before:-inset-y-1"),
    !isStatic && !selected && "hover:border-ink hover:text-ink",
    className,
  );
  const content = (
    <>
      {swatch && (
        <span aria-hidden className={cn("shrink-0 rounded-[2px] shadow-[inset_0_0_0_1px_var(--line-strong)]", size === "sm" ? "size-2.5" : "size-3")} style={{ background: swatch }} />
      )}
      {children}
    </>
  );
  if (isStatic) return <span className={cls}>{content}</span>;
  return (
    <button type="button" aria-pressed={selected} {...rest} className={cls}>
      {content}
    </button>
  );
}
