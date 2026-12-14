import "server-only";
/**
 * AI tagging for clothing photos (Claude Haiku or Gemini Flash via the provider-neutral AI interface).
 * Degrades gracefully: with no AI key every function resolves to `{ ok: false, reason: "no_key" }`
 * and callers fall back to manual tagging.
 */
import {
  AiRequestError,
  AiResponseError,
  AiUnavailableError,
  aiStatus,
  generateObject,
  type TextProvider,
} from "@/lib/ai/provider";
import { OUTPUT_COPY_RULE } from "@/lib/copy";
import { ACCESSORY_GROUPS, ETHNIC_GROUPS } from "./constants";
import { OutfitSchema, TagSchema, type ItemTags, type OutfitDetection } from "./schemas";
import { toAiImage } from "./storage";

export type AiFailure = { ok: false; reason: "no_key" | "refusal" | "unparseable" | "error"; message: string };
export type TagOutcome = { ok: true; tags: ItemTags } | AiFailure;
export type OutfitOutcome = { ok: true; garments: OutfitDetection["garments"] } | AiFailure;

export const NO_KEY_MESSAGE = "AI tagging is off. Add a Gemini or Anthropic key in Me → AI (either one works), or fill in the tags by hand. Everything else works.";

const TAGGER_SYSTEM = `You are the cataloguer for Atelier, a personal wardrobe app.
You look at one photo of a single clothing item, shoe or accessory and return precise catalogue tags.

Category groups (pick exactly one):
- top: t-shirts, shirts, polos, sweaters and knits, turtlenecks, hoodies, blouses.
- bottom: jeans, trousers, chinos, shorts, skirts, joggers.
- one_piece: dresses, jumpsuits, co-ords photographed as one piece.
- outerwear: coats, parkas, puffers, trench coats, blazers, jackets, cardigans, waistcoats.
- footwear: sneakers, chelsea boots, winter boots, loafers, oxfords, derbies, sandals, heels.
- accessory: scarves, beanies, gloves, belts, ties, sunglasses, caps, cufflinks, brooches.
- jewellery: necklaces, earrings, bracelets, rings.
- watch: wristwatches and smartwatches.
- bag: totes, backpacks, crossbody bags, clutches, briefcases.
- activewear: gym, running and base-layer wear.
- Indian garments, only when the photo clearly shows one:
  - ethnic_top: kurta, kurti, pathani, sherwani, achkan, bandhgala (closed-neck jacket), nehru jacket (sleeveless, mandarin collar), angrakha, anarkali (flared, floor-length kurta, even when sold alone), choli or saree blouse.
  - ethnic_bottom: churidar (slim, gathered at the ankle), pyjama, dhoti, salwar, patiala, palazzo, sharara, garara, lehenga skirt (when shown alone).
  - ethnic_set: a matched multi-piece outfit shown together (kurta set, lehenga with choli and dupatta, sherwani with churidar, salwar suit).
  - drape: saree (long unstitched drape with a border), dupatta (shorter scarf-like drape). A plain wool scarf is an accessory.
  - Indian shoes and jewellery stay in footwear/jewellery: juttis (closed embroidered flats), mojaris (juttis with a curled toe), kolhapuris (braided leather sandals), jhumkas, bangles, kada, maang tikka; a potli is a bag; a safa or pagdi is an accessory.

Rules:
- category: a lowercase everyday term ("parka", "chelsea boots", "oxford shirt" → category "shirt", subcategory "oxford").
- colors: 1–3 colours, dominant first, with an accurate hex sampled from the garment itself (never the background). Use common colour names ("navy", "camel", "charcoal", "olive", "burgundy").
- embellishment: name surface work when visible: sequins, beadwork, embroidery, threadwork; for Indian pieces also zari, zardozi, chikankari, mirror work, gota patti, resham, aari, kantha, phulkari, block print, bandhani. Empty list if none.
- warmth 1–5: linen/cotton voile 1, cotton shirt 2, denim/knit 3, wool blazer/heavy silk 4, wool coat/down parka/velvet 5.
- formality 1–5: loungewear 1, casual 2, smart casual 3, business/cocktail 4, black tie/wedding 5. A heavily embroidered sherwani or bridal lehenga is 5; a plain cotton kurta is 2–3.
- seasons: when it is comfortable to wear (spring, summer, autumn, winter; "monsoon" only for quick-dry pieces from a monsoon climate).
- occasions: choose from casual, work, date, party, celebration, wedding, formal, travel, gym, lounge, outdoor (festive or puja only for Indian pieces).
- brand: only if a logo or label is clearly legible; otherwise null. Never guess.
- metalTone and statementLevel: only for accessories, jewellery, watches and bags; null otherwise.
- name: short and specific, like a magazine caption: "Navy oxford shirt", "Camel wool overcoat", "Tan suede loafers".
- confidence: lower it when the photo is blurry, cropped or ambiguous.
${OUTPUT_COPY_RULE}`;

function normalise(t: ItemTags): ItemTags {
  const clamp = (n: number, lo = 1, hi = 5) => Math.min(hi, Math.max(lo, Math.round(Number.isFinite(n) ? n : 3)));
  const isAcc = ACCESSORY_GROUPS.has(t.categoryGroup);
  return {
    ...t,
    name: t.name.trim().slice(0, 80),
    category: t.category.trim().toLowerCase() || "item",
    colors: t.colors.filter((c) => /^#[0-9a-fA-F]{6}$/.test(c.hex)).slice(0, 3),
    warmth: clamp(t.warmth),
    formality: clamp(t.formality),
    occasions: [...new Set(t.occasions.map((o) => o.toLowerCase()))],
    embellishment: ETHNIC_GROUPS.has(t.categoryGroup) || t.embellishment.length ? [...new Set(t.embellishment.map((e) => e.toLowerCase()))] : [],
    metalTone: isAcc ? t.metalTone : null,
    statementLevel: isAcc && t.statementLevel != null ? clamp(t.statementLevel) : null,
    confidence: Math.min(1, Math.max(0, t.confidence)),
  };
}

type Prefer = TextProvider | "auto" | null | undefined;
const aiOn = (prefer: Prefer) => aiStatus({ text: prefer }).text !== null;

function failure(e: unknown, messages: { refusal: string; unparseable: string }): AiFailure {
  if (e instanceof AiUnavailableError) return { ok: false, reason: "no_key", message: NO_KEY_MESSAGE };
  if (e instanceof AiResponseError) {
    return e.reason === "refusal"
      ? { ok: false, reason: "refusal", message: messages.refusal }
      : { ok: false, reason: "unparseable", message: messages.unparseable };
  }
  if (e instanceof AiRequestError) {
    if (e.kind === "billing") return { ok: false, reason: "error", message: e.provider === "gemini" ? "Your Gemini account has no credit left. Add credit or turn on billing in Google AI Studio, then try again." : "Your Anthropic account has no credit left. Add credit in the Anthropic Console, then try again." };
    if (e.kind === "auth") return { ok: false, reason: "error", message: `The ${e.provider === "gemini" ? "Gemini" : "Anthropic"} API key was rejected.` };
    if (e.kind === "rate_limit") return { ok: false, reason: "error", message: "The AI is rate limited. Try again in a minute." };
    if (e.kind === "bad_request") return { ok: false, reason: "error", message: "The AI couldn't read that image." };
    return { ok: false, reason: "error", message: `AI request failed (${e.status ?? e.kind}).` };
  }
  return { ok: false, reason: "error", message: "AI tagging failed." };
}

/** Tag a single garment image. `hint` adds context (e.g. a product title from a link). */
export async function tagImage(image: Buffer, hint?: string, prefer?: Prefer): Promise<TagOutcome> {
  if (!aiOn(prefer)) return { ok: false, reason: "no_key", message: NO_KEY_MESSAGE };
  try {
    const { base64, mediaType } = await toAiImage(image);
    const tags = await generateObject({
      task: "tagger",
      system: TAGGER_SYSTEM,
      cacheSystem: true,
      schema: TagSchema,
      schemaName: "item_tags",
      maxTokens: 4096,
      prefer: prefer ?? undefined,
      parts: [
        { type: "image", mediaType, data: base64 },
        { type: "text", text: hint ? `Tag this item. Context from the product page: ${hint.slice(0, 600)}` : "Tag this item." },
      ],
    });
    return { ok: true, tags: normalise(tags) };
  } catch (e) {
    return failure(e, { refusal: "The AI declined to tag this image.", unparseable: "The AI response couldn't be read. Tag it by hand." });
  }
}

const OUTFIT_NO_KEY_MESSAGE = "Outfit splitting needs a Gemini or Anthropic key (add one in Me → AI). Add items one by one instead.";

const OUTFIT_SYSTEM = `You find individual garments and accessories in outfit or mirror photos for a wardrobe app.
List every distinct wearable item that is clearly visible on the person: tops, bottoms, outerwear, dresses, footwear,
bags, watches, visible jewellery, belts, scarves, hats, sunglasses, and Indian garments when present (kurta, sherwani, saree, lehenga, dupatta, churidar…).
For each, give a normalised bounding box (0..1 of image width/height; x,y = top-left corner) that tightly encloses the item.
Skip the phone, mirror, furniture, and anything less than ~3% of the image. Treat a saree as one drape item; a matched kurta set as separate kurta + bottom (+ dupatta).`;

/** Detect garments with bounding boxes in an outfit / mirror photo. */
export async function detectGarments(image: Buffer, prefer?: Prefer): Promise<OutfitOutcome> {
  if (!aiOn(prefer)) return { ok: false, reason: "no_key", message: OUTFIT_NO_KEY_MESSAGE };
  try {
    const { base64, mediaType } = await toAiImage(image, 1568);
    const detected = await generateObject({
      task: "outfit-split",
      system: OUTFIT_SYSTEM,
      cacheSystem: true,
      schema: OutfitSchema,
      schemaName: "outfit_garments",
      maxTokens: 4096,
      prefer: prefer ?? undefined,
      parts: [
        { type: "image", mediaType, data: base64 },
        { type: "text", text: "List each visible garment with its bounding box." },
      ],
    });
    const garments = detected.garments
      .map((g) => ({
        ...g,
        box: {
          x: Math.max(0, Math.min(1, g.box.x)),
          y: Math.max(0, Math.min(1, g.box.y)),
          width: Math.max(0, Math.min(1, g.box.width)),
          height: Math.max(0, Math.min(1, g.box.height)),
        },
      }))
      .filter((g) => g.box.width * g.box.height > 0.002)
      .slice(0, 12);
    return { ok: true, garments };
  } catch (e) {
    const f = failure(e, { refusal: "The AI declined to analyse this photo.", unparseable: "Couldn't split that photo. Try adding items one by one." });
    return f.reason === "no_key" ? { ...f, message: OUTFIT_NO_KEY_MESSAGE } : f;
  }
}
