"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { PinMark } from "./pin";

/**
 * PinList: the "In this look" list. Rows are separated by hairlines, no boxes. Give it a heading id.
 *
 *   <HudLabel as="h2" tone="ink" id="in-look">In this look</HudLabel>
 *   <PinList aria-labelledby="in-look">
 *     <PinRow n={1} src={a} name="Grey merino crew" meta="Knit, grey" detail="$165" selected onSelect={() => setSel(1)}
 *       action={<IconButton …/>} />
 *   </PinList>
 */
export function PinList({ children, className, "aria-labelledby": labelledBy, "aria-label": label }: { children: ReactNode; className?: string; "aria-labelledby"?: string; "aria-label"?: string }) {
  return (
    <ol aria-labelledby={labelledBy} aria-label={label} className={cn("divide-y divide-line border-y border-line", className)}>
      {children}
    </ol>
  );
}

/**
 * PinRow: one numbered row. Thumbnail (with the same square pin as the photo) · mono meta line · name · detail
 * (price, wears) · action. The row body is a button (`onSelect`, aria-pressed) or a link (`href`); `action` sits
 * beside it so its own button stays separate. Selected: the pin inverts and the row gets an ink rule on the left.
 */
export function PinRow({
  n,
  src,
  alt = "",
  thumb,
  name,
  meta,
  detail,
  action,
  selected,
  onSelect,
  href,
  className,
}: {
  n: number;
  src?: string;
  alt?: string;
  /** Custom thumbnail node instead of `src`. */
  thumb?: ReactNode;
  name: ReactNode;
  /** Short mono line above the name ("Knit · grey", "Worn 12×"). */
  meta?: ReactNode;
  /** Mono figure under the name (price, cost per wear). */
  detail?: ReactNode;
  action?: ReactNode;
  selected?: boolean;
  onSelect?: () => void;
  href?: string;
  className?: string;
}) {
  const body = (
    <>
      <span className="relative block size-16 shrink-0 overflow-hidden rounded-[4px] bg-surface-2 md:size-[72px]">
        {thumb ??
          (src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt={alt} loading="lazy" decoding="async" className="size-full object-contain p-1" />
          ) : null)}
        <PinMark n={n} selected={selected} tone="ui" size={20} className="absolute right-1 top-1 text-[11px]" />
      </span>
      <span className="min-w-0 flex-1">
        {meta && <span className="hud block truncate">{meta}</span>}
        <span className="mt-0.5 block truncate text-small font-medium text-ink">{name}</span>
        {detail && <span className="mono mt-0.5 block text-[13px] text-ink-2">{detail}</span>}
      </span>
    </>
  );
  const bodyCls = cn(
    "flex min-h-11 min-w-0 flex-1 items-center gap-3 py-3 text-left outline-offset-[-2px]",
    "transition-[opacity] duration-[var(--dur-quick)]",
  );
  return (
    <li className={cn("relative flex items-center gap-2", className)}>
      <span aria-hidden className={cn("absolute -left-3 top-3 bottom-3 w-[2px] bg-ink transition-opacity duration-[var(--dur-quick)]", selected ? "opacity-100" : "opacity-0")} />
      {href ? (
        <Link href={href} aria-current={selected ? "true" : undefined} className={bodyCls}>
          {body}
        </Link>
      ) : onSelect ? (
        <button type="button" onClick={onSelect} aria-pressed={!!selected} className={bodyCls}>
          {body}
        </button>
      ) : (
        <div className={bodyCls}>{body}</div>
      )}
      {action && <span className="shrink-0">{action}</span>}
    </li>
  );
}
