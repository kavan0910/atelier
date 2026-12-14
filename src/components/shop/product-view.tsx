"use client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronIcon, CloseIcon } from "@/components/room/icons";
import { useReducedMotion } from "@/components/shell/motion-prefs";
import { GhostTitle, HudLabel, MetaGrid, Orbit, PinMark, Stage, type MetaRow } from "@/components/studio";
import { cn } from "@/components/ui";
import { ProductArtwork, useResolvedArt, type ProductArt } from "./product-tile";

/** The product page artwork, with a cut-off cutout replaced by its store photo. */
function ResolvedArtwork({ art }: { art: ProductArt }) {
  return <ProductArtwork art={useResolvedArt(art)} eager />;
}

export type ProductEntry = {
  id: string;
  name: string;
  brand?: string | null;
  art: ProductArt;
  /** HUD line above the title, e.g. "Uniqlo" or "Wishlist". */
  context: string;
  price: ReactNode;
  why?: ReactNode;
  rows: MetaRow[];
  actions: ReactNode;
  /** A short line under the actions (messages, undo). */
  footer?: ReactNode;
};

/**
 * The product page: one product floating on the studio sweep with its siblings orbiting behind it, the name set
 * huge with a ghost behind, the price in mono, why it suits you, the facts, and the actions. ←/→ (or the
 * thumbnails, or tapping a product behind) turns the orbit to another product; Esc or Close returns to the grid.
 * Full screen on every width: a stage on top on phones, stage left and details right on desktop.
 */
export function ProductView({
  entries,
  openId,
  onSelect,
  onClose,
  label,
}: {
  entries: ProductEntry[];
  openId: string | null;
  onSelect: (id: string) => void;
  onClose: () => void;
  /** What these products are, for the dialog and the strip ("Picks from Uniqlo"). */
  label: string;
}) {
  const [mounted, setMounted] = useState(false);
  // Portal target only exists on the client.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);
  const entry = entries.find((e) => e.id === openId) ?? null;
  if (!mounted || !entry) return null;
  return createPortal(<Page entries={entries} entry={entry} onSelect={onSelect} onClose={onClose} label={label} />, document.body);
}

function Page({ entries, entry, onSelect, onClose, label }: { entries: ProductEntry[]; entry: ProductEntry; onSelect: (id: string) => void; onClose: () => void; label: string }) {
  const reduced = useReducedMotion();
  const titleId = useId();
  const root = useRef<HTMLDivElement>(null);
  const details = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const idx = Math.max(0, entries.findIndex((e) => e.id === entry.id));
  const n = entries.length;
  const go = (d: number) => onSelect(entries[(idx + d + n) % n].id);
  const goRef = useRef(go);
  const closeRef = useRef(onClose);
  useEffect(() => {
    goRef.current = go;
    closeRef.current = onClose;
  });

  // Open: lock the page, focus Close, studio cut in. Close: restore focus.
  useEffect(() => {
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    const returnFocus = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus({ preventScroll: true });
    root.current?.animate(
      reduced ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: "scale(1.012)" }, { opacity: 1, transform: "scale(1)" }],
      { duration: reduced ? 150 : 360, easing: "cubic-bezier(.22,1,.36,1)" },
    );
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return closeRef.current();
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key === "ArrowRight") goRef.current(1);
      if (e.key === "ArrowLeft") goRef.current(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.documentElement.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
      returnFocus?.focus?.({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per open
  }, []);

  // Switching products: the details settle in while the orbit turns.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    details.current?.animate(reduced ? [{ opacity: 0.3 }, { opacity: 1 }] : [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], {
      duration: reduced ? 150 : 320,
      easing: "cubic-bezier(.22,1,.36,1)",
    });
  }, [entry.id, reduced]);

  const ghost = entry.name.trim().split(/\s+/).pop();

  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-lenis-prevent
      className="fixed inset-0 z-[70] overflow-y-auto overscroll-contain bg-canvas text-ink"
    >
      <div className="mx-auto grid min-h-full w-full max-w-[1680px] grid-cols-1 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        {/* Stage */}
        <div className="relative md:sticky md:top-0 md:h-dvh md:p-6 md:pr-0">
          <Stage
            flush
            className="h-[52svh] min-h-[340px] md:h-full md:rounded-stage"
            label={<HudLabel tone="ink">{label}</HudLabel>}
            meta={
              <span className="mono text-[11px] text-ink-2">
                {String(idx + 1).padStart(2, "0")} / {String(n).padStart(2, "0")}
              </span>
            }
            metaAt="bottom-right"
            aria-label={label}
          >
            {n > 1 ? (
              <Orbit
                className="absolute inset-x-0 bottom-[16%] top-[12%] md:bottom-[18%]"
                size={0.5}
                items={entries.map((e) => ({ id: e.id, label: e.name, node: <ProductArtwork art={{ ...e.art, alt: e.id === entry.id ? e.name : "" }} eager /> }))}
                selectedId={entry.id}
                onSelect={onSelect}
              />
            ) : (
              <div className="absolute inset-x-0 bottom-[16%] top-[12%] grid place-items-center">
                <div className="w-1/2">
                  <ResolvedArtwork art={{ ...entry.art, alt: entry.name }} />
                </div>
              </div>
            )}
            {n > 1 && (
              <div className="absolute inset-x-0 bottom-3 z-[3] flex items-center justify-center gap-2 px-14 md:bottom-6">
                <StripButton label="Previous product" onClick={() => go(-1)}>
                  <ChevronIcon dir="left" size={18} />
                </StripButton>
                <ol aria-label="Products" className="no-scrollbar flex min-w-0 gap-1.5 overflow-x-auto px-1 py-1">
                  {entries.map((e, i) => {
                    const on = e.id === entry.id;
                    return (
                      <li key={e.id} className="shrink-0">
                        <button
                          type="button"
                          onClick={() => onSelect(e.id)}
                          aria-pressed={on}
                          aria-label={`${i + 1}, ${e.name}`}
                          className={cn(
                            "relative grid size-11 place-items-center overflow-hidden rounded-[4px] bg-surface/70 transition-[box-shadow,opacity] duration-[var(--dur-quick)] md:size-12",
                            on ? "shadow-[inset_0_0_0_1.5px_var(--ink)]" : "opacity-70 shadow-[inset_0_0_0_1px_var(--line-strong)] hover:opacity-100",
                          )}
                        >
                          {e.art.src && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={e.art.src} alt="" referrerPolicy="no-referrer" className={cn("size-full", e.art.cutout || e.art.drawing ? "object-contain p-1" : "object-cover")} />
                          )}
                          <PinMark n={i + 1} selected={on} tone="ui" size={16} className="absolute left-0.5 top-0.5 text-[9px]" />
                        </button>
                      </li>
                    );
                  })}
                </ol>
                <StripButton label="Next product" onClick={() => go(1)}>
                  <ChevronIcon dir="right" size={18} />
                </StripButton>
              </div>
            )}
          </Stage>
          <button
            ref={closeBtn}
            type="button"
            onClick={onClose}
            aria-label="Close product page"
            className="absolute right-3 top-3 z-[4] grid size-11 place-items-center rounded-control bg-surface text-ink shadow-[var(--shadow-1)] transition-transform duration-[var(--dur-quick)] active:scale-95 md:hidden"
          >
            <CloseIcon size={20} />
          </button>
        </div>

        {/* Details */}
        <div className="relative px-4 pb-16 pt-6 md:flex md:min-h-dvh md:flex-col md:px-10 md:pb-10 md:pt-6 xl:px-14">
          <div className="hidden justify-end md:flex">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close product page"
              className="inline-flex min-h-11 items-center gap-2 rounded-control px-3 text-small text-ink-2 transition-colors duration-[var(--dur-quick)] hover:bg-surface-2 hover:text-ink"
            >
              Close <CloseIcon size={18} />
            </button>
          </div>
          <div ref={details} className="md:my-auto md:py-8">
            <HudLabel>{entry.brand && entry.brand.toLowerCase() !== entry.context.toLowerCase() ? `${entry.brand}, ${entry.context}` : entry.context}</HudLabel>
            <GhostTitle as="h2" ghost={ghost} className="mt-3">
              <span id={titleId}>{entry.name}</span>
            </GhostTitle>
            <div className="mt-5">{entry.price}</div>
            {entry.why && (
              <div className="mt-7 max-w-prose">
                <HudLabel as="h3">Why it suits you</HudLabel>
                <div className="mt-2 text-body text-ink-2">{entry.why}</div>
              </div>
            )}
            <div className="mt-7 flex flex-wrap items-center gap-2">{entry.actions}</div>
            {entry.footer && <div className="mt-3">{entry.footer}</div>}
            <MetaGrid rows={entry.rows} className="mt-9" />
          </div>
        </div>
      </div>
    </div>
  );
}

function StripButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="grid size-11 shrink-0 place-items-center rounded-control text-ink-2 transition-[background-color,color,transform] duration-[var(--dur-quick)] hover:bg-surface hover:text-ink active:scale-95"
    >
      {children}
    </button>
  );
}
