/** Words and constants shared by the best-shape server and sheet. No imports, so the browser can use it. */

/** What the sheet says under the result. It is an illustration, not a forecast. */
export const BEST_SHAPE_NOTE = "An AI illustration of what steady training and good food could look like on your frame. It isn't a prediction, and everyone's results differ.";

export const BEST_SHAPE_NO_PHOTO = "Add your best-shape photo first: a full-length front photo. Left, right and back photos make the result more accurate.";

/** The photos "Your best shape" is made from (its own set, separate from the avatar's photos). Front is required. */
export const BEST_PHOTO_KINDS = ["front", "left", "right", "back"] as const;
export type BestPhotoKind = (typeof BEST_PHOTO_KINDS)[number];

export const BEST_PHOTO_LABEL: Record<BestPhotoKind, { label: string; tip: string }> = {
  front: { label: "Front", tip: "Required. Full length, facing the camera, arms slightly away from your body." },
  left: { label: "Left side", tip: "Your left side toward the camera, arms relaxed." },
  right: { label: "Right side", tip: "Your right side toward the camera, arms relaxed." },
  back: { label: "Back", tip: "Back to the camera, feet hip-width apart." },
};

/** Privacy, in plain words, shown where the photos are added. */
export const BEST_SHAPE_PRIVACY =
  "Only used to make this. Stored in your private folder, never shown to anyone else, and sent to Gemini only when you ask for your best shape. Removing or replacing a photo also deletes the pictures made from it.";
