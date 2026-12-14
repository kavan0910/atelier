/**
 * Pure portrait helpers (no I/O): cache keys and the prompt. Kept free of `server-only` so tests can check the
 * prompt. Server only in practice (node:crypto); the browser imports the angle list from ./angles.
 *
 * Consistency strategy (multi-reference): the `front` angle is rendered first from the person's own photos. Every
 * other angle is rendered from that finished front render as the canonical reference ("same person, same outfit,
 * same lighting; move the camera") plus the identity photos, so all six frames show one person in one outfit.
 */
import { createHash } from "node:crypto";
import type { Measurements } from "../db/schema";
import { ANGLES, ANGLE_LABEL, isAngle, type Angle } from "./angles";

export { ANGLES, ANGLE_LABEL, isAngle, type Angle };

/** Bump whenever the prompt text or reference layout changes: old renders then miss the cache and re-render. */
export const PORTRAIT_PROMPT_VERSION = 4; // 4: light, bright studio backdrop (was dark charcoal)
/**
 * Part of every portrait cache key. FROZEN: prompt and code changes must not throw away someone's portrait. Renders
 * are re-made only when the person changes their inputs (photos, captures, measurements, model/quality) or presses
 * Regenerate. Bump this only to deliberately invalidate everyone's renders; PORTRAIT_PROMPT_VERSION is just a label
 * stored with each render. (Frozen at 4 so the renders made with prompt v4 stay valid.)
 */
export const PORTRAIT_CACHE_EPOCH = 4;

/** "base" = plain neutral clothes (Me, onboarding); otherwise the sorted unique item ids. */
export function itemKeyOf(itemIds: readonly string[] | null): string {
  if (!itemIds || itemIds.length === 0) return "base";
  return [...new Set(itemIds)].sort().join(",");
}

const sha = (...chunks: (string | Uint8Array)[]) => {
  const h = createHash("sha256");
  for (const c of chunks) h.update(c).update("\0");
  return h.digest("hex");
};

export const hashBytes = (b: Uint8Array) => sha(b);

/**
 * Identity fingerprint: every input that shapes how the person looks. A new photo, a changed measurement hint, a
 * new prompt version or a different model each invalidate the cache naturally.
 */
export function identityHash(input: {
  front: Uint8Array;
  side?: Uint8Array | null;
  back?: Uint8Array | null;
  faces?: readonly Uint8Array[];
  hints: string;
  model: string;
  /** Cache epoch (defaults to PORTRAIT_CACHE_EPOCH, never to the prompt version: prompt changes keep renders). */
  promptVersion?: number;
  /** Guided capture frames (`capturesFingerprint`): a recapture re-renders every angle. */
  captures?: string;
}): string {
  return sha(
    "front",
    hashBytes(input.front),
    "side",
    input.side ? hashBytes(input.side) : "-",
    "back",
    input.back ? hashBytes(input.back) : "-",
    "faces",
    (input.faces ?? []).map(hashBytes).join(","),
    "hints",
    input.hints,
    "model",
    input.model,
    "v",
    String(input.promptVersion ?? PORTRAIT_CACHE_EPOCH),
    "captures",
    input.captures || "-",
  );
}

/**
 * Cache key for one angle of one look. Non-front angles also include the front render they were made from, so
 * regenerating the front makes the other angles re-render (to match the new front) instead of mixing two takes.
 * `variant` names a render made with another model or size than the identity's model at 2K (that combination,
 * the original one, has no variant so its cached renders stay valid): see `renderVariant`.
 */
export function portraitKey(identity: string, itemKey: string, angle: Angle, frontImagePath?: string | null, variant?: string | null): string {
  if (angle !== "front" && !frontImagePath) throw new Error("A non-front angle needs the front render.");
  const base = ["portrait", identity, "items", itemKey, "angle", angle, "front", angle === "front" ? "-" : frontImagePath!];
  return variant ? sha(...base, "variant", variant) : sha(...base);
}

/** null for the original combination (identity model at 2K), otherwise "model@size". */
export function renderVariant(model: string, size: string, identityModel: string): string | null {
  return model === identityModel && size === "2K" ? null : `${model}@${size}`;
}

/** Key of a mirrored (flipped) copy of another cached render. Prefixed so it never counts as a render. */
export const MIRROR_KEY_PREFIX = "mirror:";
export function mirrorKey(sourceKey: string): string {
  return MIRROR_KEY_PREFIX + sha("mirror", sourceKey);
}

/** Key of the 2K re-make of another cached render (zoom in on a 1K frame). */
export function sharpKey(sourceKey: string, model: string, size = "2K"): string {
  return sha("sharpen", sourceKey, model, size);
}

// ---------- prompt ----------

/** Where the camera is for each angle, in words the image model follows. */
export const ANGLE_CAMERA: Record<Angle, string> = {
  // Described only in picture terms (which edge of the image the nose points to): image models follow that far
  // more reliably than "turned to their left/right", which they often mirror.
  front: "Front view. The person faces the camera squarely; nose and chest point straight out of the picture.",
  "three-quarter-left":
    "Three-quarter view facing the LEFT edge of the picture. Rotate the person 45 degrees so their nose and chest point toward the viewer's left. The viewer sees the person's left cheek and left shoulder nearer the camera; the right side of their face is partly hidden.",
  "side-left":
    "Full profile facing the LEFT edge of the picture. Rotate the person 90 degrees so their nose points at the left edge of the image. The viewer sees only the person's left side; one eye visible.",
  back: "Back view. The person faces directly away from the camera. Show the back of the head, hair and the back of the outfit; no face visible.",
  "side-right":
    "Full profile facing the RIGHT edge of the picture. Rotate the person 90 degrees so their nose points at the right edge of the image. The viewer sees only the person's right side; one eye visible. This is the mirror direction of a left profile.",
  "three-quarter-right":
    "Three-quarter view facing the RIGHT edge of the picture. Rotate the person 45 degrees so their nose and chest point toward the viewer's right. The viewer sees the person's right cheek and right shoulder nearer the camera; the left side of their face is partly hidden. This is the mirror direction of a left three-quarter view.",
};

/** Measurements as soft text hints (height and build only; the photos carry the real shape). */
export function measurementHints(m: Measurements | null | undefined): string {
  if (!m) return "";
  const bits: string[] = [];
  if (m.heightCm) bits.push(`height about ${Math.round(m.heightCm)} cm`);
  if (m.weightKg) bits.push(`weight about ${Math.round(m.weightKg)} kg`);
  const parts: string[] = [];
  if (m.chestCm) parts.push(`chest ${Math.round(m.chestCm)}`);
  if (m.waistCm) parts.push(`waist ${Math.round(m.waistCm)}`);
  if (m.hipsCm) parts.push(`hips ${Math.round(m.hipsCm)}`);
  if (m.shoulderCm) parts.push(`shoulders ${Math.round(m.shoulderCm)}`);
  if (parts.length) bits.push(`${parts.join(", ")} cm`);
  return bits.join("; ");
}

export type PortraitRef =
  | { role: "front-photo" | "side-photo" | "back-photo" | "face-photo" | "front-render" }
  /** A guided-capture frame taken from (about) the angle being rendered. `yaw` per `captures.ts`. */
  | { role: "capture-body" | "capture-face"; yaw: number; angle: Angle }
  | { role: "garment"; description: string; categoryGroup: string };

type PhotoRole = Exclude<PortraitRef["role"], "garment" | "capture-body" | "capture-face">;
export type RefRole = Exclude<PortraitRef["role"], "garment">;

/** "turned 32 degrees, nose toward the left edge of the picture" (picture terms, like ANGLE_CAMERA). */
function turnText(yaw: number): string {
  const y = ((yaw % 360) + 540) % 360 - 180; // -180..180
  const deg = Math.round(Math.abs(y));
  if (deg <= 8) return "facing the camera";
  if (deg >= 172) return "back to the camera";
  return `turned ${deg} degrees, nose toward the ${y > 0 ? "LEFT" : "RIGHT"} edge of the picture`;
}

function captureText(r: Extract<PortraitRef, { role: "capture-body" | "capture-face" }>): string {
  const ignore = "Ignore its clothes, background and lighting";
  if (r.role === "capture-face") {
    return `a REAL close photo of this person's face from about this same angle (${turnText(r.yaw)}). Match the face shape, profile, nose, jaw, ears and hairline exactly. ${ignore}`;
  }
  if (r.angle === "back") {
    return `a REAL photo of this person from behind (${turnText(r.yaw)}). Match the back of the head, hair, neck, shoulders and body depth exactly. ${ignore}`;
  }
  return `a REAL photo of this person from this same angle (${turnText(r.yaw)}). Match face shape, ears, profile, hair and body depth exactly. ${ignore}`;
}

const ROLE_TEXT: Record<PhotoRole, string> = {
  "front-render": "the finished FRONT render of this portrait. It is the canonical reference: same person, same outfit, same lighting, same backdrop, same scale",
  "front-photo": "a full-length FRONT photo of the real person. Identity and body reference",
  "side-photo": "a SIDE photo of the same person. Body shape and profile reference",
  "back-photo": "a BACK photo of the same person. Back view, hair and body shape reference",
  "face-photo": "a close FACE photo of the same person. Face detail reference",
};

const STYLE = `Style: a photorealistic fashion lookbook photograph, natural skin texture with pores and fine detail, true-to-life colour, sharp focus, no retouching look.
Pose: relaxed neutral standing pose, weight even, arms hanging slightly away from the body so the outfit's sides are visible, hands relaxed, neutral expression, mouth closed.
Framing: full body from head to toe with a little headroom above the head and a strip of floor below the feet, person centred, the same size in frame as every other angle (head near the top 8 percent, feet near the bottom 8 percent). Portrait orientation, 3:4.
Setting: a plain, seamless, very light neutral grey studio backdrop (near #F3F4F6, almost white) that runs from wall to floor with no visible horizon line. Bright, soft, even high-key studio lighting from the front and slightly above, like a clean e-commerce lookbook; a soft natural contact shadow on the floor around the feet. No vignette, no dark edges, no spotlight pool, no colour cast on the clothes or skin.
Never: text, captions, logos that are not on the garments, watermarks, borders, props, furniture, mirrors, other people, extra limbs or fingers.`;

const IDENTITY = `Preserve the person's identity exactly: face and facial features, skin tone, hair colour and style, body shape, height and proportions. Do not slim, beautify, age, de-age, lighten or darken them, or change their build. Natural skin texture.`;

/**
 * The full text instruction for one angle. `refs` lists the images in the order they are sent (image 1 = refs[0]).
 * Pure, so tests can check the identity and angle rules.
 */
export function portraitPrompt(o: {
  angle: Angle;
  refs: readonly PortraitRef[];
  hints?: string;
  base: boolean;
  /** Lean mode: the look's pieces by name when their images aren't attached (image 1 carries the outfit). */
  outfit?: readonly string[];
}): string {
  const lines = o.refs.map((r, i) => {
    const n = i + 1;
    if (r.role === "garment") return `Image ${n}: a clothing item to wear, ${r.description} (${r.categoryGroup.replace(/_/g, " ")}).`;
    if (r.role === "capture-body" || r.role === "capture-face") return `Image ${n}: ${captureText(r)}.`;
    return `Image ${n}: ${ROLE_TEXT[r.role]}.`;
  });
  const real = o.refs.some((r) => r.role === "capture-body" || r.role === "capture-face")
    ? o.angle === "front"
      ? "The REAL photos are the truth for how this person looks from this angle. Take only the person from them, never their clothes or setting."
      : "The REAL photos are the truth for how this person looks from this side: their profile, ears, jaw, hair and body depth. Do not invent these from the front view. Image 1 stays the reference for the outfit, lighting, backdrop, framing and scale."
    : "";
  const garments = o.refs.filter((r) => r.role === "garment");
  const outfit = o.base
    ? "Clothing: simple, plain, well-fitting neutral clothes: a plain fitted crew-neck t-shirt in soft grey, plain dark straight trousers and plain dark shoes. No logos, no prints, no accessories."
    : `Clothing: the person wears exactly the clothing items shown, in this wearing order (base layers first): ${garments
        .map((g) => (g.role === "garment" ? g.description : ""))
        .join("; ")}. Reproduce each garment faithfully: colour, pattern, print, embroidery, fabric, length, neckline, sleeves, fit and layering. Do not invent logos, text or details, and do not add other garments.`;
  const hints = o.hints ? `Body hints from the person's own measurements: ${o.hints}. Use them only to keep proportions right; the photos win.` : "";

  if (o.angle === "front") {
    return [
      "Create a new photograph of the real person in the reference photos, standing in a photo studio.",
      lines.join("\n"),
      IDENTITY,
      real,
      hints,
      outfit,
      `Camera: ${ANGLE_CAMERA.front}`,
      STYLE,
      "Return one image only.",
    ]
      .filter(Boolean)
      .join("\n\n");
  }
  return [
    `Image 1 is the front view of a portrait series. Make the next photograph in the same series: the same person, the same outfit, the same lighting, backdrop, framing and scale. Only the camera angle changes: rotate the camera around the person to the angle below.`,
    lines.join("\n"),
    IDENTITY,
    real,
    hints,
    o.base
      ? "Clothing: exactly the clothes in image 1, seen from the new angle."
      : !garments.length && o.outfit?.length
        ? `Clothing: exactly the outfit in image 1, seen from the new angle (${o.outfit.join("; ")}). Keep every colour, pattern and layer identical to image 1.`
        : `Clothing: exactly the outfit in image 1, seen from the new angle. The garment images show the fabric and details of each piece (${garments
          .map((g) => (g.role === "garment" ? g.description : ""))
          .join("; ")}); keep every colour, pattern and layer identical to image 1.`,
    `Camera: ${ANGLE_CAMERA[o.angle]}`,
    STYLE,
    "Return one image only.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Image roles to send for an angle, in order. Front: identity photos first. Others: the front render first (outfit
 * and lighting canon), then the real capture frames from this angle, then the older identity photos. A real face
 * frame from this angle replaces most of the straight-on face photos (they'd pull the profile toward the front).
 */
export function referenceRoles(
  angle: Angle,
  have: { side: boolean; back: boolean; faces: number; captureBody?: boolean; captureFace?: boolean },
  opts: { lean?: boolean } = {},
): RefRole[] {
  const captures: RefRole[] = [...(have.captureBody ? (["capture-body"] as const) : []), ...(have.captureFace ? (["capture-face"] as const) : [])];
  const faceCount = Math.min(have.faces, have.captureFace && angle !== "front" ? 1 : 3);
  const faces = Array.from({ length: faceCount }, () => "face-photo" as const);
  if (angle === "front") return ["front-photo", ...captures, ...(have.side ? (["side-photo"] as const) : []), ...(have.back ? (["back-photo"] as const) : []), ...faces];
  const sideFirst = angle === "back" ? (["back-photo", "side-photo"] as const) : (["side-photo", "back-photo"] as const);
  if (opts.lean) {
    // Each input image is billed (1,120 tokens on flash-lite-image), so send the canon plus the one closest body
    // view and one face view: a real frame from this angle when there is one, else the matching photo.
    const body: RefRole | null = have.captureBody ? "capture-body" : (sideFirst.find((r) => (r === "side-photo" ? have.side : have.back)) ?? null);
    const face: RefRole | null = angle === "back" ? null : have.captureFace ? "capture-face" : have.faces > 0 ? "face-photo" : null;
    return ["front-render", ...(body ? [body] : []), ...(face ? [face] : [])];
  }
  return [
    "front-render",
    ...captures,
    ...sideFirst.filter((r) => (r === "side-photo" ? have.side : have.back)),
    ...(angle === "back" ? [] : faces),
  ];
}

/** Garment images to send with a non-front angle in lean mode: only the back view can show details the front can't. */
export function leanGarments(angle: Angle): boolean {
  return angle === "back";
}

/** The instruction for a 2K re-make of a finished frame (image 1). Nothing may change but resolution and detail. */
export const SHARPEN_PROMPT = `Image 1 is a finished photograph. Make the same photograph again at a higher resolution.
Keep everything identical: the same person, face, expression, hair, body, pose and proportions; the same clothes with every colour, pattern, seam and fold; the same camera angle, framing, crop and scale; the same backdrop and lighting.
Only add fine, true detail: fabric texture, stitching, skin texture, hair strands. Do not restyle, retouch, slim, beautify, move or add anything. No text, borders or watermarks.
Return one image only.`;

// ---------- facing check ----------

export type Facing = "left" | "right" | "camera" | "away" | "unknown";

/** Which picture edge the person should face at this angle; null for front and back (nothing to check). */
export function expectedFacing(angle: Angle): "left" | "right" | null {
  if (angle === "three-quarter-left" || angle === "side-left") return "left";
  if (angle === "three-quarter-right" || angle === "side-right") return "right";
  return null;
}

/** Image models sometimes mirror left and right. Flip only when the render clearly faces the opposite edge. */
export function shouldFlip(angle: Angle, seen: Facing): boolean {
  const want = expectedFacing(angle);
  if (!want) return false;
  return (want === "left" && seen === "right") || (want === "right" && seen === "left");
}

export const FACING_QUESTION =
  "This photo shows one person. Looking at the picture as the viewer, which edge of the image does the person's nose point toward? Answer left or right. Answer camera if they face the viewer, away if we see only their back, unknown if unclear.";
