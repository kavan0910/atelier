"use client";
import type { LookItemDTO } from "@/lib/stylist/dto";
import { PinMark } from "@/components/studio";
import { cn } from "@/components/ui/cn";

/** One garment's picture: product photos are shown whole (contain), never tinted. */
export function garmentImage(item: Pick<LookItemDTO, "imageUrl">, className?: string) {
  if (!item.imageUrl) return undefined;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- user cutouts come from /api/files with auth
    <img src={item.imageUrl} alt="" loading="lazy" decoding="async" draggable={false} className={cn("size-full select-none object-contain p-[8%]", className)} />
  );
}

type Garment = Pick<LookItemDTO, "id" | "name" | "category" | "imageUrl" | "colors">;

/**
 * A look as a strip of pinned thumbnails on the studio surface: each garment with its square pin numeral, the way
 * "In this look" lists pieces. `label` is a short HUD line above ("Planned, Elevated"), `n` a look number in front.
 * `numbers` overrides the pins (e.g. a trip day showing each piece's number in the capsule).
 */
export function LookOnHook({
  items,
  n,
  label,
  selected,
  numbers,
  size = "md",
  className,
}: {
  items: Garment[];
  n?: number;
  label?: string;
  selected?: boolean;
  numbers?: number[];
  size?: "sm" | "md";
  className?: string;
}) {
  const shown = items.slice(0, 6);
  const name = items.map((i) => i.name || i.category).join(", ");
  return (
    <figure className={cn("m-0 min-w-0", className)} aria-label={`${label ? `${label} look` : "Look"}: ${name}`}>
      {(label || n != null) && (
        <figcaption className="mb-2 flex items-center gap-2">
          {n != null && <PinMark n={String(n).padStart(2, "0")} tone="ui" selected={selected} size={20} className="text-[10px]" />}
          {label && <span className={cn("hud", selected && "text-ink")}>{label}</span>}
        </figcaption>
      )}
      <ol className="flex flex-wrap gap-1.5" aria-hidden>
        {shown.map((it, i) => (
          <li
            key={it.id}
            title={it.name || it.category}
            className={cn("studio-stage relative shrink-0 overflow-hidden rounded-[4px]", size === "sm" ? "size-12" : "size-14 md:size-16")}
          >
            {garmentImage(it) ?? <span className="absolute inset-[30%] rounded-pin" style={{ background: it.colors[0]?.hex ?? "var(--surface-2)" }} />}
            <PinMark n={numbers?.[i] ?? i + 1} tone="ui" size={16} className="absolute left-0.5 top-0.5 text-[9px]" />
          </li>
        ))}
        {items.length > shown.length && (
          <li className={cn("mono grid shrink-0 place-items-center text-[12px] text-ink-3", size === "sm" ? "size-12" : "size-14 md:size-16")}>+{items.length - shown.length}</li>
        )}
      </ol>
    </figure>
  );
}

/** Who was there: "With Priya, John" before an event, "Seen by Priya, John" after it. */
export function SeenBy({ names, label = "With", max = 4, className }: { names: string[]; label?: string; max?: number; className?: string }) {
  if (!names.length) return null;
  const shown = names.slice(0, max).join(", ");
  const more = names.length > max ? ` and ${names.length - max} more` : "";
  return (
    <p className={cn("m-0 flex flex-wrap items-baseline gap-x-2 text-small text-ink-2", className)}>
      <span className="hud">{label}</span>
      <span>
        {shown}
        {more}
      </span>
    </p>
  );
}
