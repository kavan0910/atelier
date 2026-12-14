"use client";
import { useCallback, useEffect, useState } from "react";
import { FAMILY_LABEL, type FragranceEntry } from "@/lib/fragrance/core";
import { FRAGRANCE_STYLES, STYLE_LABEL, type FragrancePrefs, type FragranceStyle, type PerfumeRec } from "@/lib/fragrance/prefs";
import { formatMoney } from "@/lib/money/currency";
import { FragranceCollection } from "@/components/shop/fragrance-collection";
import * as shopApi from "@/components/shop/stores-api";
import { RefreshIcon } from "@/components/room";
import { Button, Chip, Spinner, buttonClass, inputClass } from "@/components/ui";

type Recs = { recs: PerfumeRec[]; cap: number; currency: "INR" | "CAD"; generatedAt: number; source: "search" | "knowledge" | "none"; message?: string };

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error ?? "Something went wrong.");
  return body as T;
}

/**
 * Wardrobe → Perfumes: the perfumes you own, your taste (dupes, crowd-pleasers…) and budget per bottle, and
 * perfumes to try that you don't own yet, found on the web for that taste, budget, your collection's gaps and the
 * coming weather.
 */
export function PerfumeShelf({ initial, initialPrefs, initialCap, onCount }: { initial: FragranceEntry[]; initialPrefs: FragrancePrefs; initialCap: number; onCount?: (n: number) => void }) {
  const [owned, setOwned] = useState(initial);
  const [version, setVersion] = useState(0); // remounts the collection when a suggestion is added from below
  const [prefs, setPrefs] = useState(initialPrefs);
  const [cap, setCap] = useState(initialCap);
  const [recs, setRecs] = useState<Recs | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      setRecs(refresh ? await call<Recs>("/api/fragrances/recommendations", { method: "POST", body: JSON.stringify({ action: "refresh" }) }) : await call<Recs>("/api/fragrances/recommendations"));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  // First load (cached on the server for a few days, so usually instant).
  useEffect(() => {
    let off = false;
    call<Recs>("/api/fragrances/recommendations")
      .then((r) => !off && setRecs(r))
      .catch((e: Error) => !off && setError(e.message))
      .finally(() => !off && setLoading(false));
    return () => {
      off = true;
    };
  }, []);

  const have = async (r: PerfumeRec) => {
    try {
      const next = (await shopApi.addFragrance(r.name, r.brand)).fragrances;
      setOwned(next);
      onCount?.(next.length);
      setVersion((v) => v + 1);
      setRecs((x) => (x ? { ...x, recs: x.recs.filter((y) => y !== r) } : x));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const notForMe = async (r: PerfumeRec) => {
    setRecs((x) => (x ? { ...x, recs: x.recs.filter((y) => y !== r) } : x));
    try {
      await call("/api/fragrances/recommendations", { method: "POST", body: JSON.stringify({ action: "dismiss", name: r.name, brand: r.brand }) });
    } catch {
      /* it just reappears next time */
    }
  };

  return (
    <div className="mt-8 grid gap-12 px-4 md:px-10 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-14">
      <div className="flex flex-col gap-10">
        <FragranceCollection
          key={version}
          initial={owned}
          onChanged={(next) => {
            setOwned(next);
            onCount?.(next.length);
          }}
          className=""
        />
        <TasteEditor
          prefs={prefs}
          cap={cap}
          onSaved={(p, c) => {
            setPrefs(p);
            setCap(c);
            void load();
          }}
        />
      </div>

      <section aria-labelledby="perfumes-to-try">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-3">
          <div>
            <h2 id="perfumes-to-try" className="display m-0 text-title text-ink">
              Perfumes to try
            </h2>
            <p className="m-0 mt-1 text-small text-ink-2">
              {owned.length ? "Ones you don't own" : "To start a collection"}, up to {formatMoney(recs?.cap ?? cap, recs?.currency ?? prefs.currency)} a bottle, for your taste and the coming weather.
            </p>
          </div>
          <Button size="sm" variant="secondary" icon={<RefreshIcon size={18} />} loading={loading} onClick={() => void load(true)}>
            Refresh
          </Button>
        </div>

        {loading && !recs?.recs.length ? (
          <p role="status" className="mt-6 flex items-center gap-3 text-small text-ink-2">
            <Spinner size={16} /> Looking for perfumes you&apos;d like. This can take up to a minute the first time.
          </p>
        ) : error ? (
          <p role="alert" className="mt-6 text-small text-danger">
            {error}
          </p>
        ) : recs && !recs.recs.length ? (
          <p className="mt-6 text-small text-ink-3">{recs.message ?? "No suggestions this time. Try Refresh, or loosen the budget."}</p>
        ) : (
          <ul aria-label="Perfumes to try" className="m-0 mt-2 list-none p-0">
            {recs?.recs.map((r) => (
              <li key={`${r.name}|${r.brand}`} className="border-b border-line py-5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h3 className="m-0 text-[17px] font-medium text-ink">
                    {r.name}
                    {r.brand && <span className="font-normal text-ink-3"> · {r.brand}</span>}
                  </h3>
                  {r.price != null && <span className="mono text-small text-ink">~{formatMoney(r.price, r.currency)}</span>}
                </div>
                <p className="mono m-0 mt-1 flex flex-wrap gap-x-3 text-[12px] text-ink-3">
                  {r.inspiredBy && <span className="text-ink-2">Inspired by {r.inspiredBy}</span>}
                  {r.family && <span>{FAMILY_LABEL[r.family]}</span>}
                  {r.longevity && <span>Lasts {r.longevity.replace(/^lasts\s+/i, "")}</span>}
                </p>
                {r.notes && <p className="m-0 mt-1 text-[13px] text-ink-2">Notes: {r.notes}</p>}
                <p className="m-0 mt-2 text-small text-ink-2">{r.why}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {r.links.map((l) => (
                    <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className={buttonClass({ size: "sm", variant: l.label.startsWith("On ") ? "primary" : "secondary" })}>
                      {l.label}
                    </a>
                  ))}
                  {r.research && (
                    <a href={r.research} target="_blank" rel="noopener noreferrer" className={buttonClass({ size: "sm", variant: "ghost" })}>
                      Notes on Fragrantica
                    </a>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => void have(r)}>
                    I have it
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void notForMe(r)} aria-label={`Not for me: ${r.name}`}>
                    Not for me
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {recs?.source === "knowledge" && recs.recs.length > 0 && (
          <p className="mt-3 text-[12px] text-ink-3">The web search didn&apos;t run this time, so these come from the stylist&apos;s own knowledge; prices are typical, check the shop.</p>
        )}
        {recs?.source === "search" && recs.recs.length > 0 && <p className="mt-3 text-[12px] text-ink-3">Prices are what the shops listed when searched; they change.</p>}
      </section>
    </div>
  );
}

function TasteEditor({ prefs, cap, onSaved }: { prefs: FragrancePrefs; cap: number; onSaved: (p: FragrancePrefs, cap: number) => void }) {
  const [styles, setStyles] = useState<FragranceStyle[]>(prefs.styles);
  const [budget, setBudget] = useState(prefs.maxPrice != null ? String(prefs.maxPrice) : "");
  const [notes, setNotes] = useState(prefs.notes);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = styles.join() !== prefs.styles.join() || budget !== (prefs.maxPrice != null ? String(prefs.maxPrice) : "") || notes !== prefs.notes;

  const save = async () => {
    const n = budget.trim() ? Number(budget.replace(/[^\d.]/g, "")) : null;
    if (n != null && !(n > 0)) return setError("Type a budget as a number, or leave it empty.");
    setSaving(true);
    setError(null);
    try {
      const r = await call<{ prefs: FragrancePrefs; cap: number }>("/api/fragrances/prefs", { method: "PUT", body: JSON.stringify({ styles, maxPrice: n, notes }) });
      onSaved(r.prefs, r.cap);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section aria-labelledby="perfume-taste">
      <h2 id="perfume-taste" className="m-0 text-[15px] font-medium text-ink">
        Your taste
      </h2>
      <div role="group" aria-label="Perfume styles you like" className="mt-3 flex flex-wrap gap-2">
        {FRAGRANCE_STYLES.map((s) => (
          <Chip key={s} size="sm" selected={styles.includes(s)} aria-pressed={styles.includes(s)} onClick={() => setStyles((x) => (x.includes(s) ? x.filter((y) => y !== s) : [...x, s]))}>
            {STYLE_LABEL[s]}
          </Chip>
        ))}
      </div>
      <label className="mt-4 block">
        <span className="hud">Budget per bottle ({prefs.currency})</span>
        <span className="mt-0.5 block text-[12px] text-ink-3">Also in Me → Settings → Fragrance & caps, with a monthly perfume budget.</span>
        <input
          inputMode="numeric"
          value={budget}
          onChange={(e) => setBudget(e.target.value)}
          placeholder={`Shop limit: ${formatMoney(cap, prefs.currency)}`}
          className={inputClass("mt-1")}
        />
      </label>
      <label className="mt-4 block">
        <span className="hud">In your words (optional)</span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={300}
          rows={2}
          placeholder="Love Sauvage and Acqua di Giò, nothing too sweet"
          className={inputClass("mt-1 h-auto py-2")}
        />
      </label>
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-danger">
          {error}
        </p>
      )}
      <Button className="mt-3" size="md" variant="secondary" loading={saving} disabled={!changed} onClick={() => void save()}>
        Save taste
      </Button>
    </section>
  );
}
