/** Prompt construction for the mirror check. Pure. */
import type { CategoryGroup, Color, RecommendationContext } from "../db/schema";
import { OUTPUT_COPY_RULE } from "../copy";

export const MIRROR_SYSTEM = `You are Atelier's stylist doing a mirror check: the user sends a photo of themselves wearing today's outfit.
Voice: neutral, kind and specific — like a trusted tailor. No persona, no gushing, no body judgements; talk about clothes, fit, proportion, colour and context.
Rules:
- Look at the photo first; the intended look list may differ from what they actually put on — critique what you see.
- Ground advice in the occasion and the weather given.
- Fixes must be concrete and doable in five minutes. Prefer swaps with pieces from the wardrobe candidate list, and put those pieces' exact IDs in itemIds. Never invent IDs.
- If the outfit already works, say so and keep fixes to small refinements (or none).
- Score honestly: 5 = fine but forgettable, 7 = good, 9–10 = exceptional for the occasion.
- Be brief: each list item one sentence.
- Ignore the background and anyone else in the frame. Do not comment on the person's body, weight or face.
${OUTPUT_COPY_RULE}`;

export type PromptItem = { id: string; name: string; categoryGroup: CategoryGroup; category: string; colors: Color[]; pattern?: string | null };

export type MirrorPromptInput = {
  look: PromptItem[];
  candidates: PromptItem[];
  occasion?: string | null;
  weather?: RecommendationContext["weather"] | null;
};

const MAX_CANDIDATES = 80;

function line(i: PromptItem): string {
  const colours = i.colors.map((c) => c.name).filter(Boolean).slice(0, 2).join("/");
  const pattern = i.pattern && i.pattern !== "solid" ? ` ${i.pattern}` : "";
  return `- ${i.id} · ${i.name || i.category} (${i.categoryGroup}/${i.category}${colours ? `, ${colours}` : ""}${pattern})`;
}

export function describeWeather(w: RecommendationContext["weather"] | null | undefined): string {
  if (!w) return "unknown";
  return `${Math.round(w.tempC)}°C (feels ${Math.round(w.feelsLikeC)}°C, range ${Math.round(w.minC)}–${Math.round(w.maxC)}°C), ${w.precipitationProb}% chance of rain, wind ${Math.round(w.windKph)} km/h`;
}

export function buildMirrorPrompt(input: MirrorPromptInput): string {
  const lookIds = new Set(input.look.map((i) => i.id));
  const cands = input.candidates.filter((c) => !lookIds.has(c.id)).slice(0, MAX_CANDIDATES);
  return [
    `Occasion: ${input.occasion?.trim() || "everyday"}`,
    `Weather: ${describeWeather(input.weather)}`,
    "",
    "Intended look (what they planned to wear):",
    input.look.length ? input.look.map(line).join("\n") : "- (not specified — judge from the photo)",
    "",
    "Wardrobe candidates for swaps (clean, owned):",
    cands.length ? cands.map(line).join("\n") : "- (none available)",
    "",
    "The photo follows. Return the critique.",
  ].join("\n");
}
