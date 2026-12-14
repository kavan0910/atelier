/**
 * AI stylist composer (Claude Sonnet 5.5 or Gemini, via the provider-neutral interface). Pure of DB access;
 * the object generator is injected so the eval script and tests can share it. The caller validates/repairs
 * the result with `finalizeLooks`. Throws (AiResponseError / AiRequestError / AiUnavailableError) on failure.
 */
import type { GenerateObjectOptions, TextProvider } from "@/lib/ai/types";
import { StylistOutputSchema, stylistSystemPrompt, contextBlock, fromModelOutput, wardrobeBlock, type PromptExtras } from "./prompt";
import type { ComposedLook, StylistContext, StylistItem } from "./types";

export type ObjectGenerator = <T>(o: GenerateObjectOptions<T>) => Promise<T>;

export async function composeWithAi(
  generate: ObjectGenerator,
  pool: readonly StylistItem[],
  ctx: StylistContext,
  extras: PromptExtras = {},
  prefer?: TextProvider | "auto",
): Promise<ComposedLook[]> {
  const output = await generate({
    task: "stylist",
    system: stylistSystemPrompt(pool),
    cacheSystem: true,
    schema: StylistOutputSchema,
    schemaName: "stylist_looks",
    maxTokens: 16000,
    prefer,
    parts: [
      // Wardrobe is stable across reshuffles/occasions on the same day → cache breakpoint after it.
      { type: "text", text: wardrobeBlock(pool), cache: true },
      { type: "text", text: contextBlock(pool, ctx, extras) },
    ],
  });
  return fromModelOutput(output);
}
