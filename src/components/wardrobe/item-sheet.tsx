"use client";
import { useMemo, useState, type ReactNode } from "react";
import { Button, Sheet, cn } from "@/components/ui";
import { FloatingProduct, GhostTitle, HudLabel, MetaBlock, MetaGrid, Orbit, Stage, type MetaRow } from "@/components/studio";
import { Segmented, SectionLabel } from "./controls";
import { ETHNIC_GROUPS, GROUP_LABELS, LAUNDRY_STATES, costPerWear, formatMoney, imageUrl } from "@/lib/wardrobe/constants";
import { careAdvice, careKind, careProfile, fabricCare } from "@/lib/wardrobe/care";
import { FAMILY_LABEL, guessFamily } from "@/lib/fragrance/core";
import type { Item } from "@/lib/wardrobe/filters";
import { itemsApi } from "./client-api";
import { ItemEditor, diffDraft, toDraft, type ItemDraft } from "./item-editor";
import { ItemImage } from "./item-image";
import { PhotoTools, ProductMatch } from "./product-match";

const pad2 = (n: number) => String(n).padStart(2, "0");

function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function relDays(ts: number | null): string {
  if (!ts) return "Never";
  const days = Math.floor((Date.now() - ts) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 30) return `${days} days ago`;
  return new Date(ts).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** The usual care for a fabric (kept for callers; the care module decides per kind of piece). */
export const careFor = (fabric: string | null) => fabricCare(fabric);

/** "Footwear, sneakers"; a perfume reads "Fragrance" (or "Fragrance, attar"), never "Accessories, fragrance". */
function categoryLine(item: Item, kind: ReturnType<typeof careKind>): string {
  if (kind === "fragrance") return /^(fragrances?|perfumes?)$/i.test(item.category.trim()) ? "Fragrance" : `Fragrance, ${item.category}`;
  return `${GROUP_LABELS[item.categoryGroup]}, ${item.category}`;
}

type Ring = { ids: string[]; label: string };

/**
 * The pieces that orbit with this one on the item page: what it has been worn with (two or more), otherwise the
 * other pieces on its rail. The opened piece comes first; up to 6 in all, so the ring stays legible.
 */
function ringFor(item: Item, all: Item[], wornWith: Record<string, string[]>): Ring {
  const byId = new Map(all.map((i) => [i.id, i]));
  const worn = (wornWith[item.id] ?? []).filter((id) => byId.has(id));
  if (worn.length >= 2) return { ids: [item.id, ...worn.slice(0, 5)], label: "Worn with" };
  const kind = careKind(item);
  const rail = all.filter((i) => i.id !== item.id && i.status === item.status && i.categoryGroup === item.categoryGroup && (careKind(i) === "fragrance") === (kind === "fragrance")).slice(0, 5);
  return { ids: [item.id, ...rail.map((i) => i.id)], label: `More ${careProfile(item).groupLabel.toLowerCase()}` };
}

const srcOf = (i: Item) => imageUrl(i.cutoutImage, 960) ?? imageUrl(i.originalImage, 960) ?? undefined;

/**
 * The item page: a product page for one piece. The piece floats on the studio stage with a contact shadow, the
 * pieces it is worn with (or its rail-mates) orbit behind it; its name is set huge with a faint ghost. Facts in a
 * mono MetaGrid; a thumbnail strip turns the orbit to another piece. Laundry, set, photo clean-up, "Is this it?",
 * the editor, archive and delete follow. Full screen on phones, a wide side panel on desktop.
 */
export function ItemSheet({
  item,
  all,
  wornWith = {},
  onOpen,
  onClose,
  onItems,
  onRemove,
}: {
  item: Item | null;
  all: Item[];
  wornWith?: Record<string, string[]>;
  onOpen?: (id: string) => void;
  onClose: () => void;
  onItems: (items: Item[]) => void;
  onRemove: (id: string) => void;
}) {
  // The orbit ring is fixed when a piece is opened, so moving along the strip turns the same ring.
  const [ring, setRing] = useState<Ring | null>(null);
  if (item && (!ring || !ring.ids.includes(item.id))) setRing(ringFor(item, all, wornWith));

  const byId = useMemo(() => new Map(all.map((i) => [i.id, i])), [all]);
  const ringItems = (ring?.ids ?? []).map((id) => byId.get(id)).filter((i): i is Item => !!i);
  const name = item ? item.name || "Untitled piece" : undefined;
  // The piece's own shelf: perfumes are their own "Fragrance" section even when filed under accessories.
  const profile = item ? careProfile(item) : null;
  const railMates = item ? all.filter((i) => i.status === item.status && i.categoryGroup === item.categoryGroup && (careKind(i) === "fragrance") === (profile?.kind === "fragrance")) : [];
  const position = item ? railMates.findIndex((i) => i.id === item.id) + 1 : 0;

  return (
    <Sheet
      open={!!item}
      onClose={onClose}
      side="right"
      title={name ? <span className="sr-only">{name}</span> : undefined}
      description={item && profile ? categoryLine(item, profile.kind) : undefined}
      className="h-dvh max-h-dvh! rounded-t-none! md:w-[min(1180px,96vw)]!"
    >
      {item && (
        <div className="md:grid md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] md:gap-10">
          <div className="-mx-5 md:sticky md:top-0 md:mx-0 md:self-start">
            <Stage
              flush
              className="h-[min(54dvh,460px)] md:h-[calc(100dvh-128px)] md:rounded-stage"
              label={<HudLabel className="max-md:hidden">{profile?.groupLabel}</HudLabel>}
              meta={
                <MetaBlock
                  lines={[
                    ["no", `${pad2(Math.max(position, 1))}/${pad2(railMates.length)}`],
                    ...(item.status === "owned"
                      ? ([profile?.state ? ["state", profile.state.labels[item.laundry].toLowerCase()] : ["wears", String(item.wearCount)]] as [string, string][])
                      : []),
                  ]}
                />
              }
            >
              <Orbit
                className="absolute inset-x-0 bottom-[6%] top-[14%]"
                size={0.6}
                selectedId={item.id}
                onSelect={onOpen}
                items={ringItems.map((i) => ({
                  id: i.id,
                  label: i.name || i.category,
                  node: <FloatingProduct src={srcOf(i)} alt={i.id === item.id ? (i.name || i.category) : ""} lift={8} className="w-full" imgClassName={cn(!i.cutoutImage && "rounded-panel object-cover")} />,
                }))}
              />
            </Stage>
          </div>
          <ItemDetail key={item.id} item={item} all={all} ring={ring && ringItems.length > 1 ? { label: ring.label, items: ringItems } : null} onOpen={onOpen} onClose={onClose} onItems={onItems} onRemove={onRemove} />
        </div>
      )}
    </Sheet>
  );
}

function ItemDetail({
  item,
  all,
  ring,
  onOpen,
  onClose,
  onItems,
  onRemove,
}: {
  item: Item;
  all: Item[];
  ring: { label: string; items: Item[] } | null;
  onOpen?: (id: string) => void;
  onClose: () => void;
  onItems: (items: Item[]) => void;
  onRemove: (id: string) => void;
}) {
  const [draft, setDraft] = useState<ItemDraft>(() => toDraft(item));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const changes = useMemo(() => diffDraft(item, draft), [item, draft]);
  const dirty = Object.keys(changes).length > 0;
  const cpw = costPerWear(item.price, item.wearCount);
  const setMembers = item.setId ? all.filter((i) => i.setId === item.setId && i.id !== item.id) : [];
  const candidates = all
    .filter((i) => i.id !== item.id && i.status === "owned" && (!item.setId || i.setId !== item.setId))
    // Sets are usually built within a tradition: an ethnic piece lists ethnic partners first.
    .sort((a, b) => (ETHNIC_GROUPS.has(item.categoryGroup) ? Number(ETHNIC_GROUPS.has(b.categoryGroup)) - Number(ETHNIC_GROUPS.has(a.categoryGroup)) : 0));

  const act = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const money = (n: number | null) => (n == null ? null : formatMoney(n, item.currency));
  const notSet = <span className="text-ink-3">Not set</span>;
  const wishlist = item.status === "wishlist";
  const profile = careProfile(item);
  const care = careAdvice(item);
  const family = profile.details.scent ? guessFamily(`${item.name} ${item.notes ?? ""}`) : null;
  const rows: MetaRow[] = [
    { label: "Category", value: categoryLine(item, profile.kind) },
    ...(family ? [{ label: "Scent", value: FAMILY_LABEL[family] }] : []),
    ...(!profile.details.colour ? [] : [{
      label: "Colour",
      value: item.colors.length ? (
        <span className="inline-flex flex-wrap items-center justify-end gap-x-2.5 gap-y-1">
          {item.colors.map((c, i) => (
            <span key={i} className="inline-flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-[2px] shadow-[inset_0_0_0_1px_var(--line-strong)]" style={{ background: c.hex }} />
              {c.name}
            </span>
          ))}
        </span>
      ) : (
        notSet
      ),
    }]),
    ...(profile.details.material ? [{ label: profile.details.material, value: item.fabric ?? notSet }] : []),
    { label: "Care", value: care ?? notSet, note: care ? "usual" : undefined },
    ...(profile.details.fit ? [{ label: "Fit", value: item.fit ?? notSet }] : []),
    ...(wishlist
      ? [{ label: "Price", value: money(item.price) ?? notSet }]
      : [
          { label: "Wears", value: String(item.wearCount) },
          { label: "Last worn", value: relDays(item.wornAt) },
          { label: "Price paid", value: money(item.price) ?? notSet },
          { label: "Cost per wear", value: money(cpw) ?? notSet },
        ]),
  ];

  return (
    <div className="rise-in flex min-w-0 flex-col gap-8 pt-6 md:pt-2">
      <header className="flex flex-col gap-4">
        <div aria-hidden>
          <GhostTitle as="p" ghost={item.category}>
            {draft.name || "Untitled piece"}
          </GhostTitle>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
          {item.brand && <span className="text-body text-ink-2">{item.brand}</span>}
          {wishlist ? (
            item.price != null && <span className="mono text-subheading text-ink">{money(item.price)}</span>
          ) : (
            <>
              {item.price != null && (
                <span className="mono text-subheading text-ink">
                  {money(item.price)} <span className="text-small text-ink-3">paid</span>
                </span>
              )}
              <span className="mono text-small text-ink-2">
                {item.wearCount} {item.wearCount === 1 ? "wear" : "wears"}
                {cpw != null && `, ${money(cpw)} a wear`}
              </span>
            </>
          )}
        </div>
      </header>

      {wishlist && (
        <section className="flex flex-wrap items-center gap-3" aria-label="Buy">
          <Button loading={busy === "bought"} onClick={() => act("bought", async () => onItems([await itemsApi.patch(item.id, { status: "owned", purchasedAt: Date.now() })]))}>
            I bought it
          </Button>
          {item.sourceUrl && (
            <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-h-11 items-center px-2 text-small font-medium text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink">
              View product
            </a>
          )}
          {item.price == null && <p className="basis-full text-small text-ink-2">No price yet. Add one in the details below.</p>}
        </section>
      )}

      {item.status === "owned" && (
        // Each kind of piece gets its own controls: laundry for clothes, cleaning for coats and shoes, a wash for caps
        // and scarves, and just "Wore it today" for perfume, watches, jewellery, bags and belts.
        <section className="flex flex-col gap-3" aria-label={profile.state?.section ?? "Wear"}>
          <SectionLabel>{profile.state?.section ?? "Wear"}</SectionLabel>
          {profile.state && (
            <Segmented
              label={`${profile.state.section} state`}
              value={item.laundry}
              disabled={!!busy}
              onChange={(s) => act("laundry", async () => onItems([await itemsApi.patch(item.id, { laundry: s })]))}
              options={LAUNDRY_STATES.map((s) => [s, profile.state!.labels[s]] as const)}
              className="w-full"
            />
          )}
          <div className="flex flex-wrap gap-2">
            {profile.state && item.laundry !== "clean" && (
              <Button variant="secondary" size="sm" loading={busy === "clean"} onClick={() => act("clean", async () => onItems((await itemsApi.bulk({ action: "markClean", ids: [item.id] })).items))}>
                {profile.state.reset}
              </Button>
            )}
            <Button variant="ghost" size="sm" loading={busy === "worn"} onClick={() => act("worn", async () => onItems((await itemsApi.bulk({ action: "markWorn", ids: [item.id], date: todayLocal() })).items))}>
              Wore it today
            </Button>
          </div>
        </section>
      )}

      <MetaGrid rows={rows} columns={2} />
      {item.price == null && !wishlist && <p className="-mt-5 text-small text-ink-3">Add the price in the details below to see the cost per wear.</p>}

      {ring && (
        <section aria-label={ring.label} className="flex flex-col gap-3">
          <SectionLabel>{ring.label}</SectionLabel>
          <ul role="list" data-testid="item-strip" className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 pb-1 md:mx-0 md:px-0">
            {ring.items.map((m) => {
              const current = m.id === item.id;
              return (
                <li key={m.id} className="w-[76px] shrink-0">
                  <button
                    type="button"
                    aria-current={current || undefined}
                    aria-label={current ? m.name || m.category : `Show ${m.name || m.category}`}
                    disabled={current}
                    onClick={() => onOpen?.(m.id)}
                    className={cn(
                      "block w-full rounded-panel p-1 transition-[background-color,box-shadow] duration-[var(--dur-quick)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
                      current ? "shadow-[inset_0_0_0_1.5px_var(--ink)]" : "hover:bg-surface-2",
                    )}
                  >
                    <ItemImage item={m} className="aspect-square w-full" />
                  </button>
                  <p className={cn("mt-1 truncate text-[12px]", current ? "text-ink" : "text-ink-3")}>{m.name || m.category}</p>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-4" aria-label="Photo">
        <SectionLabel>Photo</SectionLabel>
        <PhotoTools item={item} onItem={(it) => { onItems([it]); setDraft((d) => ({ ...d, name: it.name, sourceUrl: it.sourceUrl })); }} />
        <ProductMatch item={item} onItem={(it) => { onItems([it]); setDraft((d) => ({ ...d, name: it.name, sourceUrl: it.sourceUrl })); }} />
      </section>

      <section className="flex flex-col gap-3" aria-label="Set">
        <SectionLabel>Set</SectionLabel>
        {setMembers.length > 0 ? (
          <>
            <p className="text-small text-ink-2">Worn together. Each piece can still be worn on its own.</p>
            <ul className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
              {setMembers.map((m) => (
                <li key={m.id} className="w-20 shrink-0">
                  <ItemImage item={m} className="aspect-square rounded-panel" />
                  <p className="mt-1 truncate text-[12px] text-ink-2">{m.name}</p>
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" onClick={() => setPicking((p) => !p)}>
                Add to set
              </Button>
              <Button variant="ghost" size="sm" loading={busy === "ungroup"} onClick={() => act("ungroup", async () => onItems((await itemsApi.bulk({ action: "ungroup", ids: [item.id] })).items.concat(setMembers.length === 1 ? setMembers.map((m) => ({ ...m, setId: null })) : [])))}>
                Remove from set
              </Button>
            </div>
          </>
        ) : (
          <Button variant="secondary" size="sm" className="self-start" onClick={() => setPicking((p) => !p)}>
            Group into a set
          </Button>
        )}
        {picking && (
          <div className="flex flex-col gap-3 border-t border-line pt-3">
            <p className="text-small text-ink-2">Pick the pieces that go with it, for example a churidar and dupatta.</p>
            <ul className="grid max-h-72 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
              {candidates.map((c) => {
                const on = picked.includes(c.id);
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => setPicked((p) => (on ? p.filter((x) => x !== c.id) : [...p, c.id]))}
                      className={cn("w-full rounded-panel p-1 text-left transition-[background-color,box-shadow,transform] duration-[var(--dur-quick)] active:scale-[0.97]", on ? "shadow-[inset_0_0_0_1.5px_var(--ink)]" : "hover:bg-surface-2")}
                    >
                      <ItemImage item={c} className="aspect-square" />
                      <span className="block truncate px-1 py-1 text-[12px] text-ink-2">{c.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <Button
              size="sm"
              disabled={!picked.length}
              loading={busy === "group"}
              onClick={() =>
                act("group", async () => {
                  const res = await itemsApi.bulk({ action: "group", ids: [item.id, ...setMembers.map((m) => m.id), ...picked] });
                  onItems(res.items);
                  setPicking(false);
                  setPicked([]);
                })
              }
            >
              Save set
            </Button>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-4" aria-label="Details">
        <SectionLabel>Details</SectionLabel>
        <ItemEditor draft={draft} onChange={(p) => setDraft((d) => ({ ...d, ...p }))} />
      </section>

      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}

      <Footer>
        {dirty && (
          <Button block loading={busy === "save"} onClick={() => act("save", async () => onItems([await itemsApi.patch(item.id, changes)]))}>
            Save changes
          </Button>
        )}
        <div className="flex gap-2">
          {item.status === "archived" ? (
            <Button variant="secondary" size="sm" className="flex-1" loading={busy === "restore"} onClick={() => act("restore", async () => onItems([await itemsApi.patch(item.id, { status: "owned" })]))}>
              Restore
            </Button>
          ) : (
            <Button variant="secondary" size="sm" className="flex-1" loading={busy === "archive"} onClick={() => act("archive", async () => { onItems([await itemsApi.patch(item.id, { status: "archived" })]); onClose(); })}>
              Archive
            </Button>
          )}
          {confirmDelete ? (
            <Button variant="danger" size="sm" className="flex-1" loading={busy === "delete"} onClick={() => act("delete", async () => { await itemsApi.remove(item.id); onRemove(item.id); onClose(); })}>
              Delete permanently
            </Button>
          ) : (
            <Button variant="ghost" size="sm" className="flex-1 !text-danger" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
          )}
        </div>
      </Footer>
    </div>
  );
}

/** The actions bar, pinned to the bottom of the scrolling panel. */
function Footer({ children }: { children: ReactNode }) {
  return <div className="sticky -bottom-6 -mx-5 -mb-6 flex flex-col gap-3 border-t border-line bg-surface px-5 pb-6 pt-4 md:mx-0 md:px-0">{children}</div>;
}
