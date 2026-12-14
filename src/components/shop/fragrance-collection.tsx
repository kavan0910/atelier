"use client";
import { useState } from "react";
import { FAMILY_LABEL, type FragranceEntry } from "@/lib/fragrance/core";
import { PlusIcon, RefreshIcon } from "@/components/room";
import { Button, inputClass } from "@/components/ui";
import * as api from "./stores-api";

/**
 * The perfumes you own. Each is sorted into a scent family when added, so Today can pick one for the weather and
 * the fragrance picks below can suggest what your collection is missing.
 */
export function FragranceCollection({
  initial,
  onChanged,
  onUpdatePicks,
  updating = false,
  className,
}: {
  initial: FragranceEntry[];
  onChanged?: (list: FragranceEntry[]) => void;
  /** Shop: re-rank the perfume picks after the collection changes. */
  onUpdatePicks?: () => void;
  updating?: boolean;
  className?: string;
}) {
  const [list, setList] = useState(initial);
  const [name, setName] = useState("");
  const [brand, setBrand] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  const add = async () => {
    if (!name.trim()) return setError("Type the perfume's name.");
    setBusy(true);
    setError(null);
    try {
      const next = (await api.addFragrance(name.trim(), brand.trim() || null)).fragrances;
      setList(next);
      setName("");
      setBrand("");
      setDirty(true);
      onChanged?.(next);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: string) => {
    try {
      const next = (await api.removeFragrance(id)).fragrances;
      setList(next);
      setDirty(true);
      onChanged?.(next);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <section aria-labelledby="my-perfumes" className={className ?? "mt-6 rounded-panel bg-surface px-4 py-4 md:px-5"}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 id="my-perfumes" className="m-0 text-[15px] font-medium text-ink">
          Your perfumes <span className="mono text-[12px] text-ink-3">{list.length}</span>
        </h4>
        <p className="m-0 text-[13px] text-ink-3">Today picks one for the weather; the picks below fill what your collection lacks.</p>
      </div>
      {list.length > 0 ? (
        <ul aria-label="Your perfumes" className="m-0 mt-3 flex list-none flex-wrap gap-2 p-0">
          {list.map((e) => (
            <li key={e.id} className="flex items-center gap-2 rounded-pin border border-line py-1 pl-3 pr-1 text-[13px]">
              <span className="text-ink">{e.name}</span>
              {e.brand && <span className="text-ink-3">{e.brand}</span>}
              <span className="mono text-[11px] text-ink-3">{FAMILY_LABEL[e.family]}</span>
              <button type="button" aria-label={`Remove ${e.name}`} onClick={() => void remove(e.id)} className="grid size-6 place-items-center rounded-full text-ink-3 hover:bg-surface-2 hover:text-ink">
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-small text-ink-3">Add the perfumes you own: Today will suggest one for the weather, and new picks will add what you don&apos;t have yet.</p>
      )}
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <label className="min-w-[10rem] flex-[2]">
          <span className="sr-only">Perfume name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Perfume, e.g. Bleu de Chanel" autoComplete="off" className={inputClass()} aria-invalid={error ? true : undefined} />
        </label>
        <label className="min-w-[8rem] flex-1">
          <span className="sr-only">Brand (optional)</span>
          <input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Brand (optional)" autoComplete="off" className={inputClass()} />
        </label>
        <Button type="submit" size="md" variant="secondary" loading={busy} icon={<PlusIcon size={18} />}>
          Add perfume
        </Button>
        {dirty && onUpdatePicks && (
          <Button type="button" size="md" variant="ghost" loading={updating} icon={<RefreshIcon size={18} />} onClick={onUpdatePicks}>
            Update picks
          </Button>
        )}
      </form>
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
