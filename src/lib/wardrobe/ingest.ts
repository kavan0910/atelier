import "server-only";
import { aiPrefs } from "@/lib/ai/preferences";
/** Ingestion pipeline: save images → AI tags (if available) → pending_review item. */
import type { CategoryGroup } from "@/lib/db/schema";
import { createItem, type Item } from "./queries";
import { saveImage } from "./storage";
import { tagImage, type AiFailure } from "./tagger";
import type { ItemTags } from "./schemas";
import { newId } from "./core";
import { cleanupPhoto, type CleanupOutcome } from "./cleanup";

/** `cleanup` is present when an AI clean-up was asked for: ok, or why not (the client then cuts out on-device). */
export type IngestResult = { item: Item; ai: { ok: true } | AiFailure; cleanup?: { ok: true } | Extract<CleanupOutcome, { ok: false }> };

function tagsToFields(t: ItemTags) {
  return {
    name: t.name,
    categoryGroup: t.categoryGroup,
    category: t.category,
    subcategory: t.subcategory,
    colors: t.colors,
    pattern: t.pattern,
    fabric: t.fabric,
    warmth: t.warmth,
    formality: t.formality,
    seasons: t.seasons,
    occasions: t.occasions,
    fit: t.fit,
    brand: t.brand,
    embellishment: t.embellishment,
    metalTone: t.metalTone,
    statementLevel: t.statementLevel,
    aiConfidence: t.confidence,
  };
}

export async function ingestImage(
  userId: string,
  opts: {
    original: Buffer;
    cutout?: Buffer | null;
    /** Ask for an AI clean-up (upright product shot on a clean background) as the cutout. Ignored when `cutout` is given. */
    cleanup?: boolean;
    hint?: string;
    fallbackGroup?: CategoryGroup;
    fallbackName?: string;
    extra?: { brand?: string | null; price?: number | null; currency?: string | null; sourceUrl?: string | null; name?: string | null; notes?: string | null };
  },
): Promise<IngestResult> {
  const id = newId();
  const originalImage = await saveImage(userId, opts.original, "original", id);
  let cutoutImage: string | null = null;
  if (opts.cutout) {
    try {
      cutoutImage = await saveImage(userId, opts.cutout, "cutout", id);
    } catch {
      cutoutImage = null; // keep the original if the cutout is unreadable
    }
  }
  // Tag the browser cutout when present (same pixels, clean background → better colours), else the user's photo.
  // An AI clean-up is a re-render that can invent label text, so tags always come from the real photo; that also
  // lets the two run in parallel.
  const wantsCleanup = !!opts.cleanup && !opts.cutout;
  const [tagged, cleaned] = await Promise.all([
    tagImage(opts.cutout ?? opts.original, opts.hint, aiPrefs(userId).text),
    wantsCleanup ? cleanupPhoto(userId, opts.original) : Promise.resolve(null),
  ]);
  let cleanup: IngestResult["cleanup"];
  if (cleaned?.ok) {
    try {
      cutoutImage = await saveImage(userId, cleaned.cutout, "cutout", id);
      cleanup = { ok: true };
    } catch {
      cleanup = { ok: false, reason: "failed", message: "The clean-up didn't work this time, so your photo is used as is." };
    }
  } else if (cleaned) {
    cleanup = { ok: false, reason: cleaned.reason, message: cleaned.message };
  }
  const fields = tagged.ok
    ? tagsToFields(tagged.tags)
    : { name: opts.fallbackName ?? "", categoryGroup: opts.fallbackGroup ?? ("top" as CategoryGroup), category: "item" };
  const extra = opts.extra ?? {};
  const item = createItem(userId, {
    id,
    ...fields,
    name: fields.name || extra.name || opts.fallbackName || "",
    brand: extra.brand ?? ("brand" in fields ? fields.brand : null),
    price: extra.price ?? null,
    currency: extra.currency ?? null,
    sourceUrl: extra.sourceUrl ?? null,
    notes: extra.notes ?? null,
    status: "pending_review",
    originalImage,
    cutoutImage,
  });
  return { item, ai: tagged.ok ? { ok: true } : tagged, ...(cleanup ? { cleanup } : {}) };
}
