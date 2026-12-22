/**
 * "Your best shape": the person's own best-shape photo (a full-length front photo, plus optional left, right and
 * back photos) edited to show them after a stretch of steady training and eating well. Pure helpers (no I/O): the
 * prompt, the cache key and the output aspect ratio. The flow is in ./best-shape-service.ts.
 *
 * It is its own prompt, never the portrait prompt: the portrait prompt forbids changing the build, this one changes
 * only the build. Cache keys are prefixed and carry their own version, so nothing here touches portrait renders
 * (PORTRAIT_CACHE_EPOCH).
 */
import { createHash } from "node:crypto";
import type { BodyFrame } from "../db/schema";
import { BEST_PHOTO_KINDS, type BestPhotoKind } from "./best-shape-copy";

export { BEST_SHAPE_NOTE, BEST_SHAPE_NO_PHOTO, BEST_PHOTO_KINDS, BEST_PHOTO_LABEL, BEST_SHAPE_PRIVACY, type BestPhotoKind } from "./best-shape-copy";

/** Label stored with each render, and part of its cache key: bump it to re-make everyone's best-shape renders. */
export const BEST_SHAPE_PROMPT_VERSION = 2; // 2: made from the person's own photos (was: edit of the base portrait)

/** The `portraits.itemKey` of a best-shape render. Never an item id, so it can't collide with a look. */
export const BEST_SHAPE_ITEM_KEY = "best-shape";

/** Aspect ratios the image model accepts that suit a standing person, most upright first. */
export const BEST_SHAPE_RATIOS = ["9:16", "2:3", "3:4", "4:5", "1:1"] as const;
export type BestShapeRatio = (typeof BEST_SHAPE_RATIOS)[number];

/** The supported ratio closest to the photo's own shape (so the result keeps the photo's framing). */
export function ratioFor(width: number, height: number): BestShapeRatio {
  if (!(width > 0) || !(height > 0)) return "3:4";
  const target = Math.log(width / height);
  let best: BestShapeRatio = "3:4";
  let bestDiff = Infinity;
  for (const r of BEST_SHAPE_RATIOS) {
    const [w, h] = r.split(":").map(Number);
    const d = Math.abs(Math.log(w / h) - target);
    if (d < bestDiff) {
      best = r;
      bestDiff = d;
    }
  }
  return best;
}

const FRAME_TEXT: Record<BodyFrame, string> = {
  masculine: "Keep their own build type: broader shoulders and chest, a leaner waist, defined arms and legs. Athletic, not bulky.",
  feminine: "Keep their own build type: toned shoulders, arms, back, glutes and legs, a defined waist. Fit and strong, not bulky, and do not add a masculine physique.",
  neutral: "Keep their own natural build type. Add tone and strength evenly. Do not push the body toward a more masculine or more feminine shape than it has now.",
};

const EXTRA_TEXT: Record<Exclude<BestPhotoKind, "front">, string> = {
  left: "a photo of the same person's LEFT side",
  right: "a photo of the same person's RIGHT side",
  back: "a photo of the same person from BEHIND",
};

/**
 * The instruction for the edit. Image 1 is the person's own front photo; any further images, in the order of
 * `extras`, show the same person from the side or behind and are for understanding their shape only. `hints` are the
 * person's own measurements as text (see `measurementHints`).
 */
export function bestShapePrompt(o: { frame: BodyFrame; hints?: string; extras?: readonly Exclude<BestPhotoKind, "front">[] }): string {
  const extras = o.extras ?? [];
  const refs = extras.length
    ? `${extras.map((k, i) => `Image ${i + 2} is ${EXTRA_TEXT[k]}.`).join(" ")} Use them only to understand this person's real shape, posture and where they carry weight, so the change is right from every angle. Do not copy their pose or background, and return only the front view.`
    : "";
  return [
    "Image 1 is a full-length photograph of a real person, taken by themselves for this purpose. Make the same photograph again, showing the same person at their best realistic shape: about a year of steady strength training, regular activity and good eating.",
    refs,
    "Change only body composition and posture:\n- a little less body fat, most visibly around the waist, stomach, chest and jawline;\n- more muscle tone and definition in the shoulders, arms, chest, back, glutes and legs;\n- better posture: shoulders back and down, chest open, standing tall.",
    FRAME_TEXT[o.frame],
    "Keep it healthy, realistic and achievable for this frame: lean and athletic, never bodybuilder-level, no extreme definition, no visible veins, no exaggerated proportions. If the person is already lean and fit, change very little: improve tone and posture only. If the person looks underweight, do not make them thinner; add healthy muscle instead.",
    "Keep exactly identical: the face and facial features (a slightly leaner face is natural), skin tone and texture, hair colour and style, height, bone structure and proportions (shoulder width, limb length, hand and foot size), tattoos, scars and birthmarks, the pose, the camera, the framing and scale, the room, the background and the lighting.",
    "Keep exactly what the person is wearing in image 1: the same garments, colours and fit, only draped on the new shape. If part of the body is bare in image 1, it stays bare in the same way. Do not add, remove or change any clothing, accessories, logos or text.",
    o.hints ? `Body hints from the person's own measurements: ${o.hints}. Use them only to keep proportions believable.` : "",
    "Natural skin texture with pores and fine detail, true-to-life colour, sharp focus, no retouching look.",
    "Never: text, captions, watermarks, borders, props, other people, extra limbs or fingers.",
    "Return one image only.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

const sha = (...chunks: string[]) => {
  const h = createHash("sha256");
  for (const c of chunks) h.update(c).update("\0");
  return h.digest("hex");
};

/**
 * Cache key of one best-shape render. It names every photo it is made from (by content hash, in a fixed order, so
 * adding, replacing or removing any one makes a new render), the output ratio, the frame and hints that shape the
 * prompt, the prompt version, the model and the size.
 */
export function bestShapeKey(o: { photos: Partial<Record<BestPhotoKind, string>>; ratio: string; frame: BodyFrame; hints: string; model: string; size: string }): string {
  const photos = BEST_PHOTO_KINDS.map((k) => `${k}=${o.photos[k] ?? "-"}`).join(",");
  return "best:" + sha("best-shape", photos, o.ratio, o.frame, o.hints, o.model, o.size, String(BEST_SHAPE_PROMPT_VERSION));
}
