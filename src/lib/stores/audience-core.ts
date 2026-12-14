/**
 * Who a store product is for, when its listing doesn't say ("The Mahika", "Space Cadet Tee"). Pure helpers; the AI
 * call and the cache live in ./audience.ts.
 */
import type { Frame } from "@/lib/money/gaps-core";
import { KIDS, MEN, UNISEX, WOMEN, WOMEN_CUT } from "./shopify";

export type Audience = "men" | "women" | "unisex" | "kids";

/** Only a men's or women's department needs the check, and only for products whose text doesn't already say. */
export function needsAudienceCheck(text: string, frame: Frame): boolean {
  if (frame === "neutral") return false;
  return !(MEN.test(text) || WOMEN.test(text) || UNISEX.test(text) || KIDS.test(text) || WOMEN_CUT.test(text));
}

/** Does a product for `audience` belong in this department? Children's pieces never do. */
export function audienceFits(audience: Audience | undefined, frame: Frame): boolean {
  if (!audience) return true; // unknown: keep (never hide a pick because a check failed)
  if (audience === "kids") return false;
  if (frame === "masculine") return audience !== "women";
  if (frame === "feminine") return audience !== "men";
  return true;
}

export const AUDIENCE_SYSTEM = `You sort store products by who they are made and sold for: "men", "women", "unisex" or "kids".
Use every clue: the photo (who models it, the cut and fit: cropped, fitted at the waist, bust darts, feminine silhouettes, small sizes for children), the product name (women's given names are common for womenswear lines), and the product URL.
"unisex" only when the piece is clearly sold for everyone (says unisex, or a boxy tee or hoodie shown on both). If unsure between men and unisex, answer "unisex". If it is cut for women or modelled by a woman, answer "women". If modelled by a child or sized for children, answer "kids".`;
