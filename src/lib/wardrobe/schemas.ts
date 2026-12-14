/**
 * Zod schemas shared by API routes, the tagger and client forms. Client-safe.
 */
import { z } from "zod";
import { CATEGORY_GROUPS } from "../db/schema";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "hex colour like #1a2b3c");
export const ColorSchema = z.object({ name: z.string().min(1).max(40), hex });

/** What Claude returns for a single garment image. Every field required (nullable where unknown). */
export const TagSchema = z.object({
  name: z.string().describe("Short, specific display name, e.g. 'Navy oxford shirt' or 'Camel wool overcoat'. Max ~5 words."),
  categoryGroup: z.enum(CATEGORY_GROUPS),
  category: z.string().describe("Lowercase garment type, e.g. 'shirt', 'sweater', 'parka', 'jeans', 'chelsea boots', 'watch', 'kurta'."),
  subcategory: z.string().nullable().describe("More specific style, e.g. 'oxford', 'mandarin collar', 'banarasi', 'chelsea'. null if none."),
  colors: z
    .array(z.object({ name: z.string(), hex: z.string().describe("#rrggbb") }))
    .describe("1-3 colours, dominant first, each with a common name and an accurate #rrggbb hex."),
  pattern: z.string().nullable().describe("solid, stripe, check, floral, paisley, geometric, block print, ikat, bandhani, ..."),
  fabric: z.string().nullable().describe("Best guess: cotton, linen, silk, denim, wool, polyester, leather, khadi, chanderi, velvet, ..."),
  warmth: z.number().int().describe("1 very light (linen, summer) .. 5 very warm (wool coat, heavy velvet)."),
  formality: z.number().int().describe("1 loungewear .. 3 smart casual .. 5 black tie / wedding."),
  seasons: z.array(z.enum(["spring", "summer", "monsoon", "autumn", "winter"])),
  occasions: z.array(z.string()).describe("From: casual, work, date, party, celebration, wedding, formal, travel, gym, lounge, outdoor (festive, puja for Indian pieces)."),
  fit: z.string().nullable().describe("slim, regular, relaxed, oversized, tailored, straight, wide, flared. null for accessories."),
  brand: z.string().nullable().describe("Only if a logo or label is clearly visible. Otherwise null."),
  embellishment: z.array(z.string()).describe("Surface work if any: sequins, beadwork, embroidery, threadwork; Indian work such as zari, zardozi, chikankari, mirror work. Empty if none."),
  metalTone: z.enum(["gold", "silver", "rose_gold", "mixed"]).nullable().describe("Accessories, jewellery, watches, bags only. null otherwise."),
  statementLevel: z.number().int().nullable().describe("Accessories only: 1 minimal .. 5 show-stopping. null otherwise."),
  confidence: z.number().describe("0..1 overall confidence in these tags."),
});
export type ItemTags = z.infer<typeof TagSchema>;

/** Garments detected in an outfit / mirror photo. Boxes are normalised 0..1 (x,y = top-left). */
export const OutfitSchema = z.object({
  garments: z.array(
    z.object({
      label: z.string().describe("Short description, e.g. 'white linen shirt', 'tan loafers'."),
      categoryGroup: z.enum(CATEGORY_GROUPS),
      box: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }),
    }),
  ),
});
export type OutfitDetection = z.infer<typeof OutfitSchema>;

const nullableStr = (max = 120) => z.string().trim().max(max).nullable().optional();
const scale = z.number().int().min(1).max(5);

/** Editable item fields (create + patch). */
export const ItemFieldsSchema = z.object({
  status: z.enum(["pending_review", "owned", "wishlist", "archived"]),
  name: z.string().trim().max(120),
  categoryGroup: z.enum(CATEGORY_GROUPS),
  category: z.string().trim().min(1).max(60),
  subcategory: nullableStr(60),
  colors: z.array(ColorSchema).max(6),
  pattern: nullableStr(40),
  fabric: nullableStr(60),
  warmth: scale,
  formality: scale,
  seasons: z.array(z.string().max(20)).max(6),
  occasions: z.array(z.string().max(30)).max(16),
  fit: nullableStr(40),
  brand: nullableStr(80),
  price: z.number().nonnegative().max(1e9).nullable().optional(),
  currency: z.string().trim().max(8).nullable().optional(),
  purchasedAt: z.number().int().nullable().optional(),
  condition: nullableStr(40),
  embellishment: z.array(z.string().max(40)).max(12),
  setId: nullableStr(40),
  metalTone: z.enum(["gold", "silver", "rose_gold", "mixed"]).nullable().optional(),
  statementLevel: scale.nullable().optional(),
  laundry: z.enum(["clean", "worn", "laundry"]),
  wearCount: z.number().int().min(0).max(100000),
  cooldownDays: z.number().int().min(0).max(365).nullable().optional(),
  sourceUrl: z.string().url().max(2000).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
});
export const ItemPatchSchema = ItemFieldsSchema.partial();
export type ItemPatch = z.infer<typeof ItemPatchSchema>;

export const ItemCreateSchema = ItemFieldsSchema.partial().extend({
  categoryGroup: z.enum(CATEGORY_GROUPS),
  category: z.string().trim().min(1).max(60),
});
export type ItemCreate = z.infer<typeof ItemCreateSchema>;

export const BulkActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("markWorn"), ids: z.array(z.string()).min(1).max(50), date: z.string().optional() }),
  z.object({ action: z.literal("markClean"), ids: z.array(z.string()).min(1).max(500) }),
  z.object({ action: z.literal("group"), ids: z.array(z.string()).min(2).max(10) }),
  z.object({ action: z.literal("ungroup"), ids: z.array(z.string()).min(1).max(10) }),
  z.object({ action: z.literal("setStatus"), ids: z.array(z.string()).min(1).max(500), status: z.enum(["owned", "wishlist", "archived"]) }),
]);
export type BulkAction = z.infer<typeof BulkActionSchema>;
