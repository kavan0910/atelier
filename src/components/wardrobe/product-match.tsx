"use client";
/* eslint-disable @next/next/no-img-element -- product photos come from the brand's store CDN; ours from /api/files */
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Spinner, cn } from "@/components/ui";
import { CheckIcon } from "@/components/room/icons";
import { formatMoney, imageUrl } from "@/lib/wardrobe/constants";
import type { Item } from "@/lib/wardrobe/filters";
import { ApiError, itemsApi, type MatchCandidate, type MatchResult } from "./client-api";
import { fieldCls } from "./controls";
import { removeBackgroundSafe } from "./image-tools";

/** After a product photo replaces the piece's photo, cut it out on-device (as for a product link). Best effort. */
async function cutOut(item: Item): Promise<Item> {
  const src = imageUrl(item.originalImage);
  if (!src) return item;
  const cut = await removeBackgroundSafe(src);
  return cut ? itemsApi.uploadCutout(item.id, cut).catch(() => item) : item;
}

const scoreLabel = (s: number | null) => (s == null ? null : s >= 0.75 ? "Likely match" : s >= 0.45 ? "Close" : null);

/**
 * "Is this it?" — the piece's brand store, searched for the exact product. Shows up to six candidates (photo, name,
 * price, how close it looks); picking one lets you choose which of its photos to use, and that photo replaces yours.
 * Skip keeps your photo. A pasted product link works too, for when the search misses.
 */
export function ProductMatch({ item, auto = false, onItem, onSkip, className }: { item: Item; auto?: boolean; onItem: (item: Item) => void; onSkip?: () => void; className?: string }) {
  const [state, setState] = useState<"idle" | "searching" | "done" | "error">("idle");
  const [result, setResult] = useState<MatchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<MatchCandidate | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [link, setLink] = useState("");
  const started = useRef(false);
  const brand = item.brand?.trim();

  const search = useCallback(
    async (fresh = false) => {
      setState("searching");
      setError(null);
      setPicked(null);
      try {
        setResult(await itemsApi.findMatches(item.id, fresh));
        setState("done");
      } catch (e) {
        setError(e instanceof ApiError ? e.message : "The search didn't work. Try again.");
        setState("error");
      }
    },
    [item.id],
  );

  useEffect(() => {
    if (auto && brand && !item.sourceUrl && !started.current) {
      started.current = true;
      void search();
    }
  }, [auto, brand, item.sourceUrl, search]);

  const apply = async (url: string, image: string | null) => {
    setApplying(true);
    setError(null);
    try {
      const updated = await itemsApi.applyMatch(item.id, url, image);
      onItem(updated);
      onItem(await cutOut(updated));
      setResult(null);
      setPicked(null);
      setState("idle");
      setLink("");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't use that product. Try another.");
    } finally {
      setApplying(false);
    }
  };

  if (!brand) return null;

  const head = (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="hud text-ink-2">Is this it?</p>
        <p className="mt-1 text-small text-ink-2">
          {item.sourceUrl ? "Matched to a product page. Search again to pick a different one." : `Find this piece on ${brand}’s own site and use its product photo.`}
        </p>
      </div>
      {onSkip && state !== "searching" && (
        <Button variant="ghost" size="sm" onClick={onSkip}>
          Skip
        </Button>
      )}
    </div>
  );

  const pasteLink = (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (link.trim()) void apply(link.trim(), null);
      }}
    >
      <label className="sr-only" htmlFor={`match-link-${item.id}`}>
        Product link
      </label>
      <input id={`match-link-${item.id}`} type="url" inputMode="url" placeholder={`Paste the ${brand} product link`} value={link} onChange={(e) => setLink(e.target.value)} className={fieldCls} />
      <Button type="submit" variant="secondary" size="sm" disabled={!link.trim() || applying} loading={applying && !picked}>
        Use
      </Button>
    </form>
  );

  return (
    <section aria-label="Find the exact product" className={cn("flex flex-col gap-4", className)}>
      {head}

      {state === "idle" && (
        <div className="flex flex-col gap-3">
          <Button variant="secondary" size="sm" className="self-start" onClick={() => void search()}>
            Find it on {brand}’s site
          </Button>
          {pasteLink}
        </div>
      )}

      {state === "searching" && (
        <div className="flex items-center gap-3 py-2" aria-live="polite">
          <Spinner size={20} label="Searching" />
          <p className="text-small text-ink-2">Looking through {brand}’s store and comparing photos. This can take up to a minute.</p>
        </div>
      )}

      {state === "error" && (
        <div className="flex flex-col gap-3">
          <p role="alert" className="text-small text-danger">{error}</p>
          <Button variant="secondary" size="sm" className="self-start" onClick={() => void search(true)}>
            Try again
          </Button>
        </div>
      )}

      {state === "done" && result && (
        <div className="flex flex-col gap-4">
          {result.candidates.length === 0 ? (
            <p className="text-small text-ink-2">
              {result.status === "no_store"
                ? `Couldn’t find ${brand}’s online store.`
                : result.status === "blocked"
                  ? `${result.stores[0] ?? "The store"} didn’t let us read its product pages.`
                  : `No close match on ${result.stores[0] ?? `${brand}’s site`}.`}{" "}
              Paste the product link below if you find it, or keep your photo.
            </p>
          ) : (
            <>
              <p className="text-small text-ink-3">
                From {result.stores[0]}. {result.candidates.some((c) => (c.score ?? 0) >= 0.45) ? "Pick the one you own." : "None of these look like a close match; pick one only if it’s yours."}
              </p>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {result.candidates.map((c) => {
                  const on = picked?.url === c.url;
                  const label = scoreLabel(c.score);
                  return (
                    <li key={c.url}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => {
                          setPicked(on ? null : c);
                          setPhoto(on ? null : c.images[0]);
                        }}
                        className={cn(
                          "flex w-full flex-col overflow-hidden rounded-panel border-2 bg-surface-2 text-left transition-[border-color,transform] duration-150 active:scale-[0.98]",
                          on ? "border-ink" : "border-transparent hover:border-line-strong",
                        )}
                      >
                        <span className="relative block aspect-[4/5] bg-white">
                          <img src={c.images[0]} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-full object-contain" />
                          {label && <span className="hud absolute left-2 top-2 rounded-pin bg-surface/90 px-1.5 py-0.5 text-ink">{label}</span>}
                          {on && (
                            <span className="absolute right-2 top-2 grid size-7 place-items-center rounded-pin bg-inverse text-on-inverse">
                              <CheckIcon size={16} />
                            </span>
                          )}
                        </span>
                        <span className="flex flex-col gap-0.5 p-2.5">
                          <span className="line-clamp-2 text-[13px] leading-snug text-ink">{c.name}</span>
                          <span className="tabular text-[12px] text-ink-3">
                            {[c.price != null ? formatMoney(c.price, c.currency) : null, c.inStock === false ? "Sold out" : null].filter(Boolean).join(" · ") || " "}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          {picked && (
            <div className="flex flex-col gap-3 border-t border-line pt-3">
              <p className="text-small text-ink-2">
                Which photo? <span className="text-ink-3">It replaces your photo; the product page is saved with the piece.</span>
              </p>
              <ul className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                {picked.images.map((src) => (
                  <li key={src} className="w-20 shrink-0">
                    <button type="button" aria-pressed={photo === src} aria-label="Use this photo" onClick={() => setPhoto(src)} className={cn("block aspect-[4/5] w-full overflow-hidden rounded-[8px] border-2 bg-white", photo === src ? "border-ink" : "border-transparent")}>
                      <img src={src} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-full object-contain" />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" loading={applying} onClick={() => void apply(picked.url, photo)}>
                  Use this product
                </Button>
                <Button variant="ghost" size="sm" disabled={applying} onClick={() => setPicked(null)}>
                  Cancel
                </Button>
                <a href={picked.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-h-11 items-center px-2 text-small text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink">
                  Open product page
                </a>
              </div>
            </div>
          )}

          {error && <p role="alert" className="text-small text-danger">{error}</p>}
          {pasteLink}
          <Button variant="ghost" size="sm" className="self-start" onClick={() => void search(true)}>
            Search again
          </Button>
        </div>
      )}
    </section>
  );
}

/**
 * The piece's photo: AI clean-up (upright product shot, background removed) or the photo exactly as taken.
 */
export function PhotoTools({ item, onItem, className }: { item: Item; onItem: (item: Item) => void; className?: string }) {
  const [busy, setBusy] = useState<null | "clean" | "mine">(null);
  const [error, setError] = useState<string | null>(null);
  if (!item.originalImage) return null;
  const run = async (kind: "clean" | "mine") => {
    setBusy(kind);
    setError(null);
    try {
      onItem(kind === "clean" ? await itemsApi.cleanup(item.id) : await itemsApi.removeCutout(item.id));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" loading={busy === "clean"} disabled={!!busy} onClick={() => void run("clean")}>
          {item.cutoutImage ? "Clean up again" : "Clean up photo"}
        </Button>
        {item.cutoutImage && (
          <Button variant="ghost" size="sm" loading={busy === "mine"} disabled={!!busy} onClick={() => void run("mine")}>
            Use my photo
          </Button>
        )}
      </div>
      {busy === "clean" && <p className="text-[12px] text-ink-3" aria-live="polite">Making an upright product shot. About ten seconds.</p>}
      {error && <p role="alert" className="text-small text-danger">{error}</p>}
    </div>
  );
}
