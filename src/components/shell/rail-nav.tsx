"use client";
import Link from "next/link";
import type { CSSProperties } from "react";
import { cn } from "@/components/ui/cn";
import { NAV, activeIndex } from "./nav-items";

/**
 * @deprecated The felt is gone. Returns a flat graphite surface so old callers (try-on curtain reveal) still render.
 */
export function velvet(fold = 24): CSSProperties {
  void fold;
  return { backgroundColor: "var(--velvet)" };
}
/** @deprecated See velvet(). */
export const VELVET_FOLDS = velvet(24);

/**
 * StudioNav: the five destinations as a simple tab row (phones: the bottom bar). Icon + literal label; the active
 * tab is ink with a short ink rule above it, the others ink-2. Add is a solid primary square (black by day, white
 * at night). Every target is ≥ 44px. `path` is the current pathname ("" while it streams: nothing active).
 */
export function StudioNav({ path, className, label = "Primary" }: { path: string; className?: string; label?: string }) {
  const active = activeIndex(path);
  return (
    <nav aria-label={label} className={cn("relative", className)}>
      <ul className="grid h-full grid-cols-5">
        {NAV.map((t, i) => {
          const isActive = i === active;
          if ("primary" in t) {
            return (
              <li key={t.href} className="flex items-center justify-center">
                <Link
                  href={t.href}
                  aria-label={t.a11y}
                  aria-current={isActive ? "page" : undefined}
                  className="group grid size-12 place-items-center rounded-control outline-offset-2"
                >
                  <span
                    className={cn(
                      "grid size-11 place-items-center rounded-control bg-primary text-on-primary",
                      "transition-[transform,background-color] duration-[var(--dur-quick)] ease-[var(--ease)] group-hover:bg-primary-hover group-active:scale-90 group-active:duration-75",
                      isActive && "shadow-[0_0_0_2px_var(--canvas),0_0_0_3.5px_var(--ink)]",
                    )}
                  >
                    <t.Icon size={22} strokeWidth={1.75} />
                  </span>
                </Link>
              </li>
            );
          }
          return (
            <li key={t.href} className="flex">
              <Link
                href={t.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "group relative flex w-full flex-col items-center justify-center gap-1 outline-offset-[-2px] transition-colors duration-[var(--dur-quick)]",
                  isActive ? "text-ink" : "text-ink-3 hover:text-ink",
                )}
              >
                <span aria-hidden className={cn("absolute top-0 h-[2px] w-5 bg-ink transition-opacity duration-[var(--dur-quick)]", isActive ? "opacity-100" : "opacity-0")} />
                <span className="transition-transform duration-[var(--dur-press)] ease-[var(--ease)] group-active:scale-90">
                  <t.Icon size={22} strokeWidth={isActive ? 1.75 : 1.5} />
                </span>
                <span className="text-[11px] font-medium leading-none">{t.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** @deprecated Renamed to StudioNav. */
export const RailNav = StudioNav;

/**
 * DesktopLinks: the header's text navigation (Today, Wardrobe, Plan, Shop). Active: ink with a 2px ink underline.
 * Add is rendered separately in the header as a primary button.
 */
export function DesktopLinks({ path, label = "Primary" }: { path: string; label?: string }) {
  const active = activeIndex(path);
  return (
    <nav aria-label={label}>
      <ul className="flex items-center gap-1">
        {NAV.map((t, i) =>
          "primary" in t ? null : (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={i === active ? "page" : undefined}
                className={cn(
                  "relative flex h-11 items-center px-3.5 text-[14px] font-medium transition-colors duration-[var(--dur-quick)]",
                  i === active ? "text-ink" : "text-ink-2 hover:text-ink",
                )}
              >
                {t.label}
                <span aria-hidden className={cn("absolute inset-x-3.5 bottom-1.5 h-[2px] bg-ink transition-opacity duration-[var(--dur-quick)]", i === active ? "opacity-100" : "opacity-0")} />
              </Link>
            </li>
          ),
        )}
      </ul>
    </nav>
  );
}
