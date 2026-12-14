"use client";
import { useId, useState, type ReactNode } from "react";
import { Chip, cn } from "@/components/ui";
import { CloseIcon, PlusIcon } from "@/components/room/icons";
import { Field, fieldCls } from "./controls";
import {
  ACCESSORY_GROUPS, CATEGORY_GROUPS, CATEGORY_SUGGESTIONS, CORE_EMBELLISHMENTS, CORE_OCCASIONS, CORE_SEASONS, ETHNIC_GROUPS, FITS,
  GROUP_LABELS, INDIAN_EMBELLISHMENTS, INDIAN_OCCASIONS, METAL_TONES, PATTERNS, categorySuggestions, visibleGroups,
} from "@/lib/wardrobe/constants";
import { useIndianWear } from "@/lib/wardrobe/use-indian-wear";
import { careProfile } from "@/lib/wardrobe/care";
import type { Item } from "@/lib/wardrobe/filters";
import type { CategoryGroup, Color } from "@/lib/db/schema";

/** Fields the editor can change. */
export type ItemDraft = Pick<
  Item,
  | "name" | "categoryGroup" | "category" | "subcategory" | "colors" | "pattern" | "fabric" | "warmth" | "formality" | "seasons"
  | "occasions" | "fit" | "brand" | "price" | "currency" | "purchasedAt" | "condition" | "embellishment" | "metalTone"
  | "statementLevel" | "notes" | "sourceUrl"
>;

export const DRAFT_KEYS: (keyof ItemDraft)[] = [
  "name", "categoryGroup", "category", "subcategory", "colors", "pattern", "fabric", "warmth", "formality", "seasons", "occasions",
  "fit", "brand", "price", "currency", "purchasedAt", "condition", "embellishment", "metalTone", "statementLevel", "notes", "sourceUrl",
];

export function toDraft(item: Item): ItemDraft {
  return Object.fromEntries(DRAFT_KEYS.map((k) => [k, item[k]])) as ItemDraft;
}

/** Only the fields that differ, ready for PATCH. */
export function diffDraft(item: Item, draft: ItemDraft): Partial<ItemDraft> {
  const out: Partial<ItemDraft> = {};
  for (const k of DRAFT_KEYS) {
    if (JSON.stringify(item[k]) !== JSON.stringify(draft[k])) (out as Record<string, unknown>)[k] = draft[k];
  }
  if (out.colors) out.colors = out.colors.map((c) => ({ ...c, name: c.name.trim() || "colour" }));
  if (out.category !== undefined && !out.category.trim()) out.category = "item";
  return out;
}

const inputCls = fieldCls;

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2">
      <span className="hud text-ink-2">{label}</span>
      {children}
    </div>
  );
}

function Scale({ label, value, onChange, low, high }: { label: string; value: number; onChange: (n: number) => void; low: string; high: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="hud text-ink-2">{label}</span>
      <div className="flex items-center gap-1.5" role="radiogroup" aria-label={label}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${label} ${n}`}
            onClick={() => onChange(n)}
            className={cn(
              "mono h-11 flex-1 rounded-control border text-small transition-[background-color,border-color,color,transform] duration-150 ease-[var(--ease)] active:scale-95 active:duration-75",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
              value === n ? "border-ink bg-inverse font-semibold text-on-inverse" : n < value ? "border-control bg-surface-2 text-ink" : "border-control text-ink-2 hover:border-ink hover:text-ink",
            )}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="flex justify-between text-[12px] text-ink-3">
        <span>{low}</span>
        <span>{high}</span>
      </div>
    </div>
  );
}

function toggle<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

const blank = (s: string) => (s.trim() === "" ? null : s);

export function ItemEditor({ draft, onChange, compact }: { draft: ItemDraft; onChange: (patch: Partial<ItemDraft>) => void; compact?: boolean }) {
  const uid = useId();
  const isAcc = ACCESSORY_GROUPS.has(draft.categoryGroup);
  // Only the fields that make sense for this kind of piece (no warmth or fit for a perfume, "Material" for shoes).
  const show = careProfile({ categoryGroup: draft.categoryGroup, category: draft.category, name: draft.name, fabric: draft.fabric }).editor;
  const isEthnic = ETHNIC_GROUPS.has(draft.categoryGroup);
  const indian = useIndianWear().on;
  const [more, setMore] = useState(false);
  // Western options first. Indian groups/occasions/embellishments show when Indian wear is on, when the piece already
  // uses them, or under "More" (a photographed kurta must still be taggable).
  const withIndian = indian || more || isEthnic;
  const mainGroups = visibleGroups([draft.categoryGroup], indian);
  const moreGroups = CATEGORY_GROUPS.filter((g) => !mainGroups.includes(g));
  const seasons = withIndian || draft.seasons.includes("monsoon") ? [...CORE_SEASONS, "monsoon"] : [...CORE_SEASONS];
  const occasions = [...CORE_OCCASIONS, ...INDIAN_OCCASIONS.filter((o) => withIndian || draft.occasions.includes(o))];
  const embellishments = [...CORE_EMBELLISHMENTS, ...INDIAN_EMBELLISHMENTS.filter((e) => withIndian || draft.embellishment.includes(e))];
  const hiddenExtras = !withIndian;
  const setColor = (i: number, c: Partial<Color>) => onChange({ colors: draft.colors.map((x, j) => (j === i ? { ...x, ...c } : x)) });

  return (
    <div className="flex flex-col gap-5">
      <Field label="Name">
        <input className={inputCls} value={draft.name} placeholder="e.g. Navy merino crew" onChange={(e) => onChange({ name: e.target.value })} />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Group">
          <select
            className={inputCls}
            value={draft.categoryGroup}
            onChange={(e) => {
              const g = e.target.value as CategoryGroup;
              onChange({ categoryGroup: g, category: CATEGORY_SUGGESTIONS[g].includes(draft.category) ? draft.category : CATEGORY_SUGGESTIONS[g][0] });
            }}
          >
            {mainGroups.map((g) => (
              <option key={g} value={g}>
                {GROUP_LABELS[g]}
              </option>
            ))}
            {moreGroups.length > 0 && (
              <optgroup label="More">
                {moreGroups.map((g) => (
                  <option key={g} value={g}>
                    {GROUP_LABELS[g]}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </Field>
        <Field label="Category">
          <input className={inputCls} list={`${uid}-cat`} value={draft.category} onChange={(e) => onChange({ category: e.target.value })} />
          <datalist id={`${uid}-cat`}>
            {categorySuggestions(draft.categoryGroup, withIndian).map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
      </div>

      <Group label="Colours">
        <div className="flex flex-col gap-2">
          {draft.colors.map((c, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                type="color"
                aria-label={`Colour ${i + 1}`}
                value={c.hex}
                onChange={(e) => setColor(i, { hex: e.target.value })}
                className="size-11 shrink-0 cursor-pointer rounded-control border border-control bg-transparent p-1"
              />
              <input className={inputCls} value={c.name} placeholder="Colour name" aria-label={`Colour ${i + 1} name`} onChange={(e) => setColor(i, { name: e.target.value })} />
              <button
                type="button"
                aria-label="Remove colour"
                onClick={() => onChange({ colors: draft.colors.filter((_, j) => j !== i) })}
                className="grid size-11 shrink-0 place-items-center rounded-control border border-control text-ink-3 transition-colors hover:border-line-strong hover:text-ink active:scale-95"
              >
                <CloseIcon size={18} />
              </button>
            </div>
          ))}
          {draft.colors.length < 4 && (
            <button
              type="button"
              onClick={() => onChange({ colors: [...draft.colors, { name: "", hex: "#8a847a" }] })}
              className="inline-flex min-h-11 items-center gap-2 self-start rounded-control px-1 text-small font-medium text-ink underline decoration-line-strong underline-offset-4 transition-colors hover:decoration-ink"
            >
              <PlusIcon size={18} />
              Add a colour
            </button>
          )}
        </div>
      </Group>

      {(show.pattern || show.fabric || show.styleDetail || show.fit) && (
        <div className="grid grid-cols-2 gap-3">
          {show.pattern && (
            <Field label="Pattern">
              <input className={inputCls} list={`${uid}-pat`} value={draft.pattern ?? ""} onChange={(e) => onChange({ pattern: blank(e.target.value) })} />
              <datalist id={`${uid}-pat`}>{PATTERNS.map((p) => <option key={p} value={p} />)}</datalist>
            </Field>
          )}
          {show.fabric && (
            <Field label={show.fabric}>
              <input className={inputCls} value={draft.fabric ?? ""} onChange={(e) => onChange({ fabric: blank(e.target.value) })} />
            </Field>
          )}
          {show.styleDetail && (
            <Field label="Style detail">
              <input className={inputCls} value={draft.subcategory ?? ""} placeholder="oxford, merino…" onChange={(e) => onChange({ subcategory: blank(e.target.value) })} />
            </Field>
          )}
          {show.fit && (
            <Field label="Fit">
              <input className={inputCls} list={`${uid}-fit`} value={draft.fit ?? ""} onChange={(e) => onChange({ fit: blank(e.target.value) })} />
              <datalist id={`${uid}-fit`}>{FITS.map((p) => <option key={p} value={p} />)}</datalist>
            </Field>
          )}
        </div>
      )}

      {show.warmth && <Scale label="Warmth" value={draft.warmth} onChange={(warmth) => onChange({ warmth })} low="Breezy" high="Very warm" />}
      {show.formality && <Scale label="Formality" value={draft.formality} onChange={(formality) => onChange({ formality })} low="Lounge" high="Black tie" />}

      <Group label="Seasons">
        <div className="flex flex-wrap gap-x-1.5 gap-y-2">
          {seasons.map((s) => (
            <Chip key={s} selected={draft.seasons.includes(s)} onClick={() => onChange({ seasons: toggle(draft.seasons, s) })}>
              {s}
            </Chip>
          ))}
        </div>
      </Group>
      <Group label="Occasions">
        <div className="flex flex-wrap gap-x-1.5 gap-y-2">
          {occasions.map((s) => (
            <Chip key={s} selected={draft.occasions.includes(s)} onClick={() => onChange({ occasions: toggle(draft.occasions, s) })}>
              {s}
            </Chip>
          ))}
          {hiddenExtras && (
            <Chip onClick={() => setMore(true)} aria-label="More options, including Indian wear">
              More
            </Chip>
          )}
        </div>
      </Group>

      {(isEthnic || more || draft.embellishment.length > 0) && (
        <Group label="Embellishment">
          <div className="flex flex-wrap gap-x-1.5 gap-y-2">
            {embellishments.map((s) => (
              <Chip key={s} selected={draft.embellishment.includes(s)} onClick={() => onChange({ embellishment: toggle(draft.embellishment, s) })}>
                {s}
              </Chip>
            ))}
          </div>
        </Group>
      )}

      {isAcc && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Metal tone">
            <select className={inputCls} value={draft.metalTone ?? ""} onChange={(e) => onChange({ metalTone: blank(e.target.value) })}>
              <option value="">Not set</option>
              {METAL_TONES.map((m) => (
                <option key={m} value={m}>
                  {m.replace("_", " ")}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Statement, 1 to 5">
            <select className={inputCls} value={draft.statementLevel ?? ""} onChange={(e) => onChange({ statementLevel: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Not set</option>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}

      {!compact && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Brand">
              <input className={inputCls} value={draft.brand ?? ""} onChange={(e) => onChange({ brand: blank(e.target.value) })} />
            </Field>
            <Field label="Condition">
              <input className={inputCls} value={draft.condition ?? ""} placeholder="new, good, worn…" onChange={(e) => onChange({ condition: blank(e.target.value) })} />
            </Field>
          </div>
          <div className="grid grid-cols-[1fr_96px] gap-3">
            <Field label="Price">
              <input
                className={inputCls}
                inputMode="decimal"
                value={draft.price ?? ""}
                onChange={(e) => {
                  const n = parseFloat(e.target.value);
                  onChange({ price: e.target.value === "" || Number.isNaN(n) ? null : n });
                }}
              />
            </Field>
            <Field label="Currency">
              <select className={inputCls} value={draft.currency ?? "CAD"} onChange={(e) => onChange({ currency: e.target.value })}>
                <option value="CAD">CAD</option>
                <option value="INR">INR</option>
                <option value="USD">USD</option>
              </select>
            </Field>
          </div>
          <Field label="Purchased">
            <input
              type="date"
              className={inputCls}
              value={draft.purchasedAt ? new Date(draft.purchasedAt).toISOString().slice(0, 10) : ""}
              onChange={(e) => onChange({ purchasedAt: e.target.value ? new Date(`${e.target.value}T12:00:00`).getTime() : null })}
            />
          </Field>
          <Field label="Notes">
            <textarea className={cn(inputCls, "h-24 py-2")} value={draft.notes ?? ""} onChange={(e) => onChange({ notes: blank(e.target.value) })} />
          </Field>
        </>
      )}
    </div>
  );
}
