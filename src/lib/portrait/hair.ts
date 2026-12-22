/**
 * "Try a hairstyle": the person's own head-and-hair crop edited to show one hairstyle. Pure helpers (no I/O): the
 * prompt and the cache key. The flow is in ./hair-service.ts. Its own prompt, never the portrait prompt, with its own
 * version, so nothing here touches portrait renders.
 */
import { createHash } from "node:crypto";
import type { HairStyle } from "./hairstyles";

/** Label stored with each render, and part of its cache key: bump it to re-make everyone's hairstyle renders. */
export const HAIR_PROMPT_VERSION = 1;

/** `portraits.itemKey` of a hairstyle render is `hair:<styleId>` (never an item id). */
export const hairItemKey = (styleId: string) => `hair:${styleId}`;
export const HAIR_ITEM_PREFIX = "hair:";

export const HAIR_NOTE = "An AI illustration of how this style could look on you. A real cut depends on your hair's texture, density and hairline, so talk it through with your barber or stylist.";

/** Shape of the crop and the render: head and shoulders, a 4:5 portrait. */
export const HAIR_RATIO = "4:5" as const;

export function hairPrompt(style: Pick<HairStyle, "label" | "text">): string {
  return [
    `Image 1 is a close photograph of a real person (head and shoulders). Make the same photograph again with exactly one change: their hair is styled as ${style.label.toLowerCase()}: ${style.text}.`,
    "Change only the hair on the head. Keep exactly identical: the face and every facial feature, eyebrows, any beard or stubble, ears, skin tone and texture, expression, head angle and pose, clothing, the background, the lighting, the framing and the crop.",
    "Keep their natural hair colour (including any grey) and their natural hair texture and density. Shape the style to suit their hair type, head shape and real hairline, so it looks like a real cut and styling done by a good barber or stylist, not a wig and not a filter. If their hair is much shorter than the style needs, show the most realistic version of it, never an exaggerated one.",
    "Photorealistic, natural strands and flyaways, true-to-life colour and sharp focus, no retouching look.",
    "Never: text, captions, watermarks, borders, props, hats, other people, or any change to the face.",
    "Return one image only.",
  ].join("\n\n");
}

const sha = (...chunks: string[]) => {
  const h = createHash("sha256");
  for (const c of chunks) h.update(c).update("\0");
  return h.digest("hex");
};

/** Cache key of one hairstyle render: the crop's bytes, the style, the prompt version, the model and the size. */
export function hairKey(o: { sourceHash: string; styleId: string; model: string; size: string }): string {
  return "hair:" + sha("hair", o.sourceHash, o.styleId, o.model, o.size, String(HAIR_PROMPT_VERSION));
}
