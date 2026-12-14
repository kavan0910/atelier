"use client";
import type { FragranceEntry } from "@/lib/fragrance/core";
import type { FragrancePrefs } from "@/lib/fragrance/prefs";
import { PerfumeShelf } from "./perfume-shelf";
import { Display, displayFor, type DisplayKind } from "@/components/studio/displays";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Button, Chip, Sheet, cn } from "@/components/ui";
import { HangerGlyph, Stage, TurnRail, type RailGarment } from "@/components/studio";
import { CloseIcon, FilterIcon, SearchIcon } from "@/components/room/icons";
import { CORE_OCCASIONS, CORE_SEASONS, GROUP_LABELS, INDIAN_OCCASIONS, LAUNDRY_STATES, formatMoney, imageUrl, visibleGroups, type CategoryGroup, type LaundryState } from "@/lib/wardrobe/constants";
import { useIndianWear } from "@/lib/wardrobe/use-indian-wear";
import { COLOR_FAMILIES } from "@/lib/wardrobe/color";
import { matchesFilters, type Item } from "@/lib/wardrobe/filters";
import { itemsApi } from "./client-api";
import { SectionLabel } from "./controls";
import { GridIcon, RailIcon } from "./intake-icons";
import { ItemImage } from "./item-image";
import { ItemSheet } from "./item-sheet";

type Tab = "owned" | "wishlist" | "archived" | "perfumes";
type View = "rails" | "grid";
type Filters = { group: CategoryGroup | null; color: string | null; occasion: string | null; season: string | null; laundry: LaundryState | null; q: string };
const EMPTY: Filters = { group: null, color: null, occasion: null, season: null, laundry: null, q: "" };
const TAB_LABEL: Record<Tab, string> = { owned: "Wardrobe", wishlist: "Wishlist", archived: "Archive", perfumes: "Perfumes" };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The small tag on a hanger: price on the wishlist, wears in the wardrobe, "Worn" when it needs a wash soon. */
function tagFor(item: Item): ReactNode {
  if (item.status === "wishlist") return item.price != null ? formatMoney(item.price, item.currency) : undefined;
  if (item.status === "owned" && item.laundry === "worn") return <>Worn</>;
  if (item.status === "owned") return <>{item.wearCount}×</>;
  return undefined;
}

/**
 * The wardrobe is the rail: one long photographic HangerRail per category on the studio canvas, the category set
 * big and heavy with a mono count. A grid view packs every piece into a dense photo grid for scanning. Search,
 * category and filters sit in one quiet row. Pieces in the wash are off the rail, in a strip under it.
 */
export function WardrobeScreen({
  initial,
  wornWith = {},
  perfumes,
}: {
  initial: Item[];
  wornWith?: Record<string, string[]>;
  /** Wardrobe → Perfumes: the perfumes you own, your taste and the per-bottle limit. */
  perfumes?: { owned: FragranceEntry[]; prefs: FragrancePrefs; cap: number };
}) {
  const [items, setItems] = useState(initial);
  const [perfumeCount, setPerfumeCount] = useState(perfumes?.owned.length ?? 0);
  // The router keeps a visited page's client state alive; take fresh server data (e.g. pieces just kept in review)
  // when it arrives, without resetting the tab, view or filters.
  const [seen, setSeen] = useState(initial);
  if (initial !== seen) {
    setSeen(initial);
    setItems(initial);
  }
  const indian = useIndianWear();
  const [tab, setTab] = useState<Tab>("owned");
  const [view, setView] = useState<View>("rails");
  const [f, setF] = useState<Filters>(EMPTY);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inTab = useMemo(() => items.filter((i) => i.status === tab), [items, tab]);
  const shown = useMemo(
    () =>
      inTab.filter((i) =>
        matchesFilters(i, {
          categoryGroup: f.group ?? undefined,
          color: f.color ?? undefined,
          occasion: f.occasion ?? undefined,
          season: f.season ?? undefined,
          laundry: f.laundry ?? undefined,
          q: f.q.trim() || undefined,
        }),
      ),
    [inTab, f],
  );
  const inWash = useMemo(() => (tab === "owned" ? shown.filter((i) => i.laundry === "laundry") : []), [shown, tab]);
  const rails = useMemo(() => {
    const hanging = tab === "owned" ? shown.filter((i) => i.laundry !== "laundry") : shown;
    // Western-first rail order; ethnic rails follow (they only exist when owned).
    return visibleGroups(hanging.map((i) => i.categoryGroup), true)
      .map((g) => ({ group: g, list: hanging.filter((i) => i.categoryGroup === g) }))
      .filter((r) => r.list.length > 0);
  }, [shown, tab]);
  /**
   * Rail view sections, each on the display that suits it: clothes on the rail, shoes on a rack, watches in a case,
   * jewellery in a tray, bags in cubbies, caps and belts on a pegboard, and perfumes (wherever they were filed) on
   * their own glass vitrine as "Fragrance".
   */
  const sections = useMemo(() => {
    const perfumes = rails.flatMap((r) => r.list.filter((i) => displayFor(i) === "perfume"));
    const out: { key: string; label: string; list: Item[]; kind: DisplayKind | null }[] = [];
    for (const { group, list } of rails) {
      const rest = list.filter((i) => displayFor(i) !== "perfume");
      if (rest.length) out.push({ key: group, label: GROUP_LABELS[group], list: rest, kind: displayFor(rest[0]) });
    }
    if (perfumes.length) out.push({ key: "fragrance", label: "Fragrance", list: perfumes, kind: "perfume" });
    return out;
  }, [rails]);
  // Category row: the Western core plus groups the owner has; ethnic groups only when owned or Indian wear is on.
  const groupsPresent = useMemo(() => visibleGroups(items.map((i) => i.categoryGroup), indian.on), [items, indian.on]);
  const groupCounts = useMemo(() => {
    const c = new Map<CategoryGroup, number>();
    for (const i of inTab) c.set(i.categoryGroup, (c.get(i.categoryGroup) ?? 0) + 1);
    return c;
  }, [inTab]);
  const occasionOptions = indian.on ? [...CORE_OCCASIONS, ...INDIAN_OCCASIONS] : CORE_OCCASIONS;
  const seasonOptions = indian.on ? [...CORE_SEASONS, "monsoon" as const] : CORE_SEASONS;
  const counts = useMemo(() => {
    const c: Record<Tab, number> = { owned: 0, wishlist: 0, archived: 0, perfumes: perfumeCount };
    for (const i of items) if (i.status in c) c[i.status as Tab]++;
    return c;
  }, [items, perfumeCount]);
  const laundryTotal = useMemo(() => items.filter((i) => i.status === "owned" && i.laundry === "laundry").length, [items]);
  const activeFilterCount = [f.color, f.occasion, f.season, f.laundry].filter(Boolean).length;
  const filtered = activeFilterCount > 0 || !!f.group || !!f.q.trim();

  const onItems = useCallback((updated: Item[]) => {
    setItems((prev) => {
      const map = new Map(updated.map((u) => [u.id, u]));
      return prev.map((p) => map.get(p.id) ?? p);
    });
  }, []);
  const onRemove = useCallback((id: string) => setItems((prev) => prev.filter((p) => p.id !== id)), []);
  const closeSheet = useCallback(() => setOpenId(null), []);
  const closeFilters = useCallback(() => setFiltersOpen(false), []);

  const markAllClean = async () => {
    setCleaning(true);
    setError(null);
    try {
      onItems((await itemsApi.bulk({ action: "markClean", ids: inWash.map((i) => i.id) })).items);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCleaning(false);
    }
  };

  const toGarment = (i: Item): RailGarment => ({
    id: i.id,
    name: i.name || i.category,
    src: imageUrl(i.cutoutImage, 320) ?? imageUrl(i.originalImage, 320) ?? undefined,
    swatch: i.colors[0]?.hex,
    tag: tagFor(i),
    testId: "wardrobe-item",
  });

  const openItem = items.find((i) => i.id === openId) ?? null;
  const count = counts[tab];

  return (
    <main className="w-full pb-24 pt-6 md:pt-10">
      <header className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5 px-4 md:px-10">
        <div className="min-w-0">
          <p className="hud">
            {tab === "perfumes" ? plural(count, "perfume") : plural(count, "piece")}
            {tab === "owned" && laundryTotal > 0 && (
              <>
                {", "}
                <a href="#in-the-wash" className="text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink">
                  {laundryTotal} in laundry
                </a>
              </>
            )}
          </p>
          <h1 className="display mt-2 text-hero text-ink">{TAB_LABEL[tab]}</h1>
        </div>

        {/* Which part of the wardrobe */}
        <div role="tablist" aria-label="Wardrobe sections" className="-mb-1 flex gap-5">
          {(["owned", "wishlist", "archived", "perfumes"] as Tab[]).map((t) => (
            <button
              key={t}
              role="tab"
              type="button"
              aria-selected={tab === t}
              onClick={() => {
                setTab(t);
                setF((x) => ({ ...x, group: null }));
              }}
              className={cn(
                "relative inline-flex min-h-11 items-center gap-1.5 text-small font-medium transition-colors duration-[var(--dur-quick)]",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
                "after:absolute after:inset-x-0 after:bottom-1 after:h-0.5 after:transition-colors",
                tab === t ? "text-ink after:bg-ink" : "text-ink-3 after:bg-transparent hover:text-ink",
              )}
            >
              {TAB_LABEL[t]}
              <span className="mono text-[11px] text-ink-3">{counts[t]}</span>
            </button>
          ))}
        </div>
      </header>

      {tab === "perfumes" && perfumes ? (
        <PerfumeShelf initial={perfumes.owned} initialPrefs={perfumes.prefs} initialCap={perfumes.cap} onCount={setPerfumeCount} />
      ) : (
      <>
      {/* One quiet row: search, category, filters, view */}
      <div className="mt-6 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 gap-y-1 border-y border-line px-4 py-2 md:mx-10 md:flex md:gap-4 md:px-0">
        <label className="relative min-w-0 md:w-72 md:shrink-0">
          <span className="sr-only">Search wardrobe</span>
          <SearchIcon size={18} className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 text-ink-3" />
          <input
            type="search"
            value={f.q}
            onChange={(e) => setF((x) => ({ ...x, q: e.target.value }))}
            placeholder="Search name, colour, fabric"
            aria-label="Search wardrobe"
            className="h-11 w-full min-w-0 rounded-none border-0 bg-transparent pl-7 pr-10 text-base text-ink placeholder:text-ink-3 focus-visible:shadow-[inset_0_-2px_0_var(--ink)] focus-visible:outline-none! [&::-webkit-search-cancel-button]:appearance-none"
          />
          {f.q && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setF((x) => ({ ...x, q: "" }))}
              className="absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-control text-ink-3 hover:text-ink"
            >
              <CloseIcon size={16} />
            </button>
          )}
        </label>
        <div
          role="group"
          aria-label="Category"
          className="no-scrollbar col-span-3 row-start-2 -mx-4 flex min-w-0 gap-4 overflow-x-auto px-4 [mask-image:linear-gradient(to_right,#000_calc(100%-32px),transparent)] md:col-auto md:row-auto md:mx-0 md:flex-1 md:border-l md:border-line md:pl-4 md:pr-0"
        >
          <CategoryButton selected={!f.group} onClick={() => setF((x) => ({ ...x, group: null }))} count={inTab.length}>
            All
          </CategoryButton>
          {groupsPresent.map((g) => (
            <CategoryButton key={g} selected={f.group === g} count={groupCounts.get(g) ?? 0} onClick={() => setF((x) => ({ ...x, group: x.group === g ? null : g }))}>
              {GROUP_LABELS[g]}
            </CategoryButton>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setFiltersOpen(true)}
          aria-label={activeFilterCount ? `Filters (${activeFilterCount})` : "Filters"}
          className={cn(
            "relative inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-control px-2.5 text-small font-medium transition-colors duration-[var(--dur-quick)] hover:bg-surface-2",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
            activeFilterCount ? "text-ink" : "text-ink-2",
          )}
        >
          <FilterIcon size={18} />
          <span className="max-md:sr-only">Filters</span>
          {activeFilterCount > 0 && <span className="mono grid size-5 place-items-center rounded-pin bg-inverse text-[11px] text-on-inverse">{activeFilterCount}</span>}
        </button>
        <div role="radiogroup" aria-label="View" className="flex shrink-0">
          {(
            [
              ["rails", "Rail", <RailIcon key="r" size={20} />],
              ["grid", "Grid", <GridIcon key="g" size={20} />],
            ] as const
          ).map(([v, label, icon]) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={view === v}
              aria-label={label}
              title={label}
              onClick={() => setView(v)}
              className={cn(
                "grid size-11 place-items-center rounded-control transition-colors duration-[var(--dur-quick)]",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
                view === v ? "bg-surface-2 text-ink" : "text-ink-3 hover:text-ink",
              )}
            >
              {icon}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-4 px-4 text-small text-danger md:px-10">
          {error}
        </p>
      )}

      <div className="mt-10">
        {inTab.length === 0 ? (
          <EmptyState tab={tab} />
        ) : shown.length === 0 ? (
          <EmptyRail
            title="No pieces match."
            body={f.q.trim() ? `Nothing in your ${TAB_LABEL[tab].toLowerCase()} matches “${f.q.trim()}” with these filters.` : "Nothing matches these filters."}
            action={
              <Button variant="secondary" size="sm" icon={<CloseIcon size={16} />} onClick={() => setF(EMPTY)}>
                Clear filters
              </Button>
            }
          />
        ) : view === "rails" ? (
          <div className="flex flex-col gap-12 md:gap-16">
            {sections.map(({ key, label, list, kind }) => (
              <section key={key} aria-labelledby={`rail-${key}`}>
                <div className="flex items-baseline gap-3 px-4 md:px-10">
                  <h2 id={`rail-${key}`} className="display text-title text-ink">
                    {label}
                  </h2>
                  <span className="mono text-small text-ink-3">{String(list.length).padStart(2, "0")}</span>
                </div>
                <div className={cn("mt-5", kind ? "md:px-7" : "md:px-10")}>
                  {kind ? (
                    <Display kind={kind} label={label} items={list.map(toGarment)} onSelect={setOpenId} />
                  ) : (
                    <TurnRail label={label} items={list.map(toGarment)} height={220} onSelect={setOpenId} />
                  )}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-10 px-4 md:px-10">
            {rails.map(({ group, list }) => (
              <section key={group} aria-labelledby={`grid-${group}`}>
                <h2 id={`grid-${group}`} className="flex items-baseline gap-2 border-b border-line pb-2">
                  <span className="display text-heading text-ink">{GROUP_LABELS[group]}</span>
                  <span className="mono text-[12px] text-ink-3">{String(list.length).padStart(2, "0")}</span>
                </h2>
                <ul role="list" className="mt-3 grid grid-cols-3 gap-x-2 gap-y-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10">
                  {list.map((item, idx) => (
                    <li key={item.id} data-testid="wardrobe-item">
                      <GridPiece item={item} eager={idx < 8} onOpen={setOpenId} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}

        {inWash.length > 0 && (
          <section id="in-the-wash" aria-labelledby="in-the-wash-title" className="mx-4 mt-16 scroll-mt-24 border-t border-line pt-5 md:mx-10">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 id="in-the-wash-title" className="flex items-baseline gap-2">
                  <span className="text-subheading font-semibold text-ink">In the wash</span>
                  <span className="mono text-small text-ink-3">{String(inWash.length).padStart(2, "0")}</span>
                </h2>
                <p className="mt-0.5 text-small text-ink-2">Off the rail until you mark {inWash.length === 1 ? "it" : "them"} clean.</p>
              </div>
              <Button variant="secondary" size="sm" loading={cleaning} onClick={markAllClean}>
                {inWash.length === 1 ? "Mark clean" : `Mark all ${inWash.length} clean`}
              </Button>
            </div>
            <ul role="list" className="no-scrollbar mt-4 flex gap-3 overflow-x-auto pb-1">
              {inWash.map((item) => (
                <li key={item.id} data-testid="wardrobe-item" className="w-24 shrink-0 md:w-28">
                  <GridPiece item={item} onOpen={setOpenId} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <Sheet open={filtersOpen} onClose={closeFilters} title="Filter" side="right">
        <div className="flex flex-col gap-7">
          <FilterGroup label="Colour">
            {COLOR_FAMILIES.map((c) => (
              <Chip key={c.id} swatch={c.swatch} selected={f.color === c.id} onClick={() => setF((x) => ({ ...x, color: x.color === c.id ? null : c.id }))}>
                {c.label}
              </Chip>
            ))}
          </FilterGroup>
          <FilterGroup label="Occasion">
            {occasionOptions.map((o) => (
              <Chip key={o} selected={f.occasion === o} onClick={() => setF((x) => ({ ...x, occasion: x.occasion === o ? null : o }))}>
                {o}
              </Chip>
            ))}
          </FilterGroup>
          <FilterGroup label="Season">
            {seasonOptions.map((s) => (
              <Chip key={s} selected={f.season === s} onClick={() => setF((x) => ({ ...x, season: x.season === s ? null : s }))}>
                {s}
              </Chip>
            ))}
          </FilterGroup>
          {tab === "owned" && (
            <FilterGroup label="Laundry">
              {LAUNDRY_STATES.map((s) => (
                <Chip key={s} selected={f.laundry === s} onClick={() => setF((x) => ({ ...x, laundry: x.laundry === s ? null : s }))}>
                  {s}
                </Chip>
              ))}
            </FilterGroup>
          )}
          <div className="sticky -bottom-6 -mx-5 -mb-6 flex gap-3 border-t border-line bg-surface px-5 pb-6 pt-4 md:-mx-6 md:px-6">
            <Button variant="secondary" className="flex-1" onClick={() => setF((x) => ({ ...EMPTY, q: x.q, group: x.group }))}>
              Reset
            </Button>
            <Button className="flex-1" onClick={closeFilters}>
              Show {shown.length}
            </Button>
          </div>
        </div>
      </Sheet>
      </>
      )}

      <ItemSheet item={openItem} all={items} wornWith={wornWith} onOpen={setOpenId} onClose={closeSheet} onItems={onItems} onRemove={onRemove} />
      {filtered && shown.length > 0 && <p className="sr-only" aria-live="polite">{plural(shown.length, "piece")} shown</p>}
    </main>
  );
}

/** A category in the quiet row: plain text, an ink rule when selected. The count is visual only. */
function CategoryButton({ selected, count, onClick, children }: { selected: boolean; count: number; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "relative inline-flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap text-small transition-colors duration-[var(--dur-quick)]",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
        "after:absolute after:inset-x-0 after:bottom-1.5 after:h-px after:transition-colors",
        selected ? "font-medium text-ink after:bg-ink" : cn("after:bg-transparent hover:text-ink", count ? "text-ink-2" : "text-ink-3"),
      )}
    >
      {children}
      {count > 0 && (
        <sup aria-hidden className="mono text-[10px] text-ink-3">
          {count}
        </sup>
      )}
    </button>
  );
}

/** One piece in the dense grid (and the wash strip): the photo on the canvas, its name and a mono tag. No box. */
/**
 * One piece in the grid. When it has both a clean cutout and your own photo, hovering (or focusing) turns the card
 * over to show the photo on its back, like turning a garment round on the hanger. No turn with reduced motion.
 */
function GridPiece({ item, eager, onOpen }: { item: Item; eager?: boolean; onOpen: (id: string) => void }) {
  const name = item.name || item.category;
  const tag = tagFor(item);
  const back = item.cutoutImage && item.originalImage ? imageUrl(item.originalImage, 640) : null;
  return (
    <button
      type="button"
      onClick={() => onOpen(item.id)}
      className="group block w-full rounded-panel text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
    >
      {back ? (
        <span className="block [perspective:900px]">
          <span className="relative block aspect-square w-full transition-transform duration-[620ms] ease-[cubic-bezier(.2,.8,.2,1)] [transform-style:preserve-3d] motion-safe:group-hover:[transform:rotateY(180deg)] motion-safe:group-focus-visible:[transform:rotateY(180deg)]">
            <ItemImage item={item} eager={eager} className="absolute inset-0 aspect-square w-full rounded-panel [backface-visibility:hidden]" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={back} alt="" loading="lazy" decoding="async" className="absolute inset-0 size-full rounded-panel object-cover [backface-visibility:hidden] [transform:rotateY(180deg)]" />
          </span>
        </span>
      ) : (
        <ItemImage item={item} eager={eager} className="aspect-square w-full rounded-panel transition-[background-color] duration-[var(--dur-quick)] group-hover:bg-surface-2" />
      )}
      <span className="mt-1.5 block truncate text-[13px] text-ink-2 group-hover:text-ink">{name}</span>
      {tag != null && <span className="mono block text-[11px] text-ink-3">{tag}</span>}
    </button>
  );
}

function FilterGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-3">
      <SectionLabel>{label}</SectionLabel>
      <div className="flex flex-wrap gap-x-1.5 gap-y-2">{children}</div>
    </div>
  );
}

/** An empty stretch of studio: the rod with one bare hanger, a line on what to do next. */
function EmptyRail({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <section className="px-4 md:px-10">
      <Stage className="flex min-h-[340px] flex-col items-center justify-center gap-6 px-6 py-14 text-center md:min-h-[420px]" label={<span className="hud">Empty rail</span>}>
        <div aria-hidden className="relative w-[min(560px,80%)]">
          <div className="h-[2px] bg-ink-2" />
          <HangerGlyph className="mx-auto -mt-[2px]" />
        </div>
        <div className="flex max-w-md flex-col items-center gap-3">
          <p className="display text-heading text-ink">{title}</p>
          {body && <p className="text-small text-ink-2">{body}</p>}
          {action && <div className="mt-2">{action}</div>}
        </div>
      </Stage>
    </section>
  );
}

function EmptyState({ tab }: { tab: Tab }) {
  if (tab === "owned")
    return <EmptyRail title="No pieces yet." body="Add photos of your clothes. Each piece hangs here, on a rail for its category." action={<Button href="/add?mode=bulk">Add pieces</Button>} />;
  if (tab === "wishlist")
    return <EmptyRail title="Your wishlist is empty." body="Paste a product link to save a piece with its price." action={<Button href="/add?mode=link">Add a link</Button>} />;
  return <EmptyRail title="No archived pieces." body="Pieces you archive from the wardrobe are kept here." />;
}
