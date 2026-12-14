/**
 * Prompt construction for the Claude stylist (pure; shared by the server composer and the eval script).
 * Layout is cache-friendly: stable system prompt → wardrobe block (cache breakpoint) → volatile context.
 */
import { z } from "zod";
import { occasionRule, needsOuterwear, isRainy, tempBand, MAX_ACCESSORIES, OUTERWEAR_REQUIRED_BELOW_C } from "./rules";
import { pairKey } from "./pairs";
import { isIndianPiece } from "../wardrobe/indian-wear";
import { OUTPUT_COPY_RULE, plainCopy } from "../copy";
import type { ComposedLook, PairScoreMap, StylistContext, StylistItem } from "./types";

export const StylistOutputSchema = z.object({
  looks: z.array(
    z.object({
      tier: z.enum(["safe", "elevated", "wildcard"]),
      itemIds: z.array(z.string()),
      why: z.string(),
    }),
  ),
});
export type StylistOutput = z.infer<typeof StylistOutputSchema>;

const SYSTEM_PROMPT = (indian: boolean) => `You are the stylist inside Atelier, a personal wardrobe app. You compose outfits only from the items you are given.

Return exactly three looks for the stated day and occasion:
- "safe": the most reliable, well-balanced choice. Proven pairings, colours that clearly work, formality right on target.
- "elevated": the same brief turned up a notch. Sharper tailoring, a layer or a considered accessory, slightly more polish, still right for the occasion.
- "wildcard": a confident, less obvious combination. An unexpected colour, pattern or texture pairing${indian ? " (Indo-western counts)" : ""} that still respects the dress code and the weather.

How a look is built:
- A base: one top plus one bottom, OR one full piece (dress, jumpsuit${indian ? ", ethnic set, sherwani, saree" : ""}).${indian ? " A saree may take one blouse." : ""} Never combine a full piece with separates.
- Exactly one pair of footwear.
- At most one outerwear piece. Outerwear is required when the dressing temperature is below ${OUTERWEAR_REQUIRED_BELOW_C}°C and outerwear is available.
- At most ${MAX_ACCESSORIES} accessories (watch, jewellery, bag, belt, etc.), at most one watch and one bag. At most one drape layer (${indian ? "dupatta, " : ""}stole, shawl).
- Every item id must come from the wardrobe list. Never invent items or ids, and never repeat an item within a look.
- The three looks must be different from each other, and different from any looks listed under "avoid".

Style judgement:
- Use colour harmony: neutrals anchor, at most two accent colours, at most one bold pattern.
- Match shoe formality to the outfit.${indian ? " Churidar or salwar go with a kurta, not a Western top. A kurta over jeans or trousers is fine." : ""}
- Respect the user's taste notes and learned pairings: lean into liked pairs, avoid disliked ones.
- In rain, prefer closed shoes and sturdy fabrics.

The "why" is one sentence of at most 22 words in a neutral, editorial stylist voice. No persona, no emojis, no exclamation marks, and do not address the user by name. Mention what makes the look work for the day.

${OUTPUT_COPY_RULE}`;

/** Default system prompt: Western wardrobe language, no Indian framing. */
export const STYLIST_SYSTEM_PROMPT = SYSTEM_PROMPT(false);
/** Adds Indian-wear rules (sarees, kurtas, Indo-western). Used only when the candidate pool holds Indian pieces. */
export const STYLIST_SYSTEM_PROMPT_INDIAN = SYSTEM_PROMPT(true);

/** System prompt for a candidate pool: Indian guidance only when Indian wear is in it (the pool is pre-filtered). */
export function stylistSystemPrompt(pool: readonly StylistItem[]): string {
  return pool.some((i) => isIndianPiece(i)) ? STYLIST_SYSTEM_PROMPT_INDIAN : STYLIST_SYSTEM_PROMPT;
}

/** Compact JSON lines for the wardrobe block. Sorted by id so the cached prefix is byte-stable. */
export function wardrobeBlock(pool: readonly StylistItem[]): string {
  const rows = [...pool]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((i) =>
      JSON.stringify({
        id: i.id,
        name: i.name || i.category,
        group: i.categoryGroup,
        category: i.subcategory ? `${i.category} (${i.subcategory})` : i.category,
        colours: i.colors.map((c) => c.name),
        pattern: i.pattern ?? undefined,
        fabric: i.fabric ?? undefined,
        warmth: i.warmth,
        formality: i.formality,
      }),
    );
  return `Wardrobe (already filtered for today: clean, rested, weather- and dress-code-appropriate). One item per line:\n${rows.join("\n")}`;
}

export type PromptExtras = {
  tasteProfile?: string;
  pairScores?: PairScoreMap;
  avoid?: readonly (readonly string[])[];
};

export function contextBlock(pool: readonly StylistItem[], ctx: StylistContext, extras: PromptExtras = {}): string {
  const rule = occasionRule(ctx.occasion);
  const lines: string[] = [];
  lines.push(`Date: ${ctx.date}`);
  lines.push(`Occasion: ${ctx.occasion} (treated as "${rule.label}", formality ${rule.formality[0]}–${rule.formality[1]} on a 1–5 scale, aim around ${rule.target})`);
  const w = ctx.weather;
  if (w) {
    lines.push(
      `Weather: ${Math.round(w.tempC)}°C, dressing for feels-like ${Math.round(w.feelsLikeC)}°C (${tempBand(w.feelsLikeC)}), ` +
        `range ${Math.round(w.minC)}–${Math.round(w.maxC)}°C, ${w.precipitationProb}% chance of precipitation${isRainy(w) ? " (treat as rainy)" : ""}, wind ${Math.round(w.windKph)} km/h, ${w.isDay ? "daytime" : "evening"}.`,
    );
    if (needsOuterwear(ctx)) lines.push("Outerwear is required today if any is listed.");
  } else {
    lines.push("Weather: unknown.");
  }
  if (extras.tasteProfile?.trim()) lines.push(`\nTaste notes:\n${extras.tasteProfile.trim()}`);

  const ids = new Set(pool.map((p) => p.id));
  const pairs = [...(extras.pairScores ?? new Map<string, number>()).entries()]
    .map(([k, s]) => ({ k, s, ab: k.split("|") }))
    .filter((p) => p.ab.every((id) => ids.has(id)) && Math.abs(p.s) >= 0.5)
    .sort((a, b) => Math.abs(b.s) - Math.abs(a.s) || a.k.localeCompare(b.k));
  const liked = pairs.filter((p) => p.s > 0).slice(0, 15);
  const disliked = pairs.filter((p) => p.s < 0).slice(0, 10);
  if (liked.length) lines.push(`\nLiked pairings (item ids, score): ${liked.map((p) => `${p.ab[0]}+${p.ab[1]} (${p.s.toFixed(1)})`).join("; ")}`);
  if (disliked.length) lines.push(`Disliked pairings: ${disliked.map((p) => `${p.ab[0]}+${p.ab[1]} (${p.s.toFixed(1)})`).join("; ")}`);
  if (extras.avoid?.length) {
    lines.push(`\nAvoid repeating these looks (shown earlier): ${extras.avoid.map((l) => `[${l.join(", ")}]`).join(" ")}`);
  }
  lines.push("\nCompose the three looks now.");
  return lines.join("\n");
}

/** Normalise the model's answer into ComposedLooks (first look per tier wins). */
export function fromModelOutput(out: StylistOutput): ComposedLook[] {
  const seen = new Set<string>();
  const looks: ComposedLook[] = [];
  for (const l of out.looks) {
    if (seen.has(l.tier)) continue;
    seen.add(l.tier);
    looks.push({ tier: l.tier, itemIds: l.itemIds.map((s) => s.trim()), reason: plainCopy(l.why) });
  }
  return looks;
}

export { pairKey };
