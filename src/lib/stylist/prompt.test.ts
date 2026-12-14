import { describe, expect, it } from "vitest";
import { STYLIST_SYSTEM_PROMPT, STYLIST_SYSTEM_PROMPT_INDIAN, contextBlock, fromModelOutput, stylistSystemPrompt, wardrobeBlock } from "./prompt";
import { composeWithAi, type ObjectGenerator } from "./ai-composer";
import { AiResponseError, type GenerateObjectOptions } from "@/lib/ai/types";
import { toPairMap } from "./pairs";
import { WARDROBE, byId, weather } from "./evals/fixtures";
import type { StylistContext } from "./types";

const pool = [byId("tee-white"), byId("jeans-indigo"), byId("sneakers-white")];
const ctx: StylistContext = { date: "2026-11-28", occasion: "cousin's sangeet", weather: weather({ feelsLikeC: 9, precipitationProb: 60 }) };

describe("prompt", () => {
  it("system prompt is static (cacheable) and persona-free", () => {
    expect(STYLIST_SYSTEM_PROMPT).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(STYLIST_SYSTEM_PROMPT).toContain("Safe".toLowerCase());
  });
  it("default system prompt has no Indian framing; the Indian variant is used only when the pool holds Indian pieces", () => {
    expect(STYLIST_SYSTEM_PROMPT).not.toMatch(/saree|kurta|sherwani|churidar|Indo-western|dupatta/i);
    expect(STYLIST_SYSTEM_PROMPT_INDIAN).toMatch(/saree/);
    expect(stylistSystemPrompt(WARDROBE.filter((i) => i.categoryGroup === "top"))).toBe(STYLIST_SYSTEM_PROMPT);
    expect(stylistSystemPrompt(WARDROBE)).toBe(STYLIST_SYSTEM_PROMPT_INDIAN);
  });
  it("wardrobe block is byte-stable regardless of input order and sends no images", () => {
    const a = wardrobeBlock(pool);
    expect(wardrobeBlock([...pool].reverse())).toBe(a);
    expect(a).not.toMatch(/cutout|image|\/api\/files/i);
    expect(a).toContain('"id":"jeans-indigo"');
    expect(a).toContain('"formality":2');
  });
  it("context block carries occasion band, weather, taste, pairs and avoid-list", () => {
    const c = contextBlock(pool, ctx, {
      tasteProfile: "Prefers muted colours.",
      pairScores: toPairMap([
        { a: "jeans-indigo", b: "tee-white", score: 3 },
        { a: "sneakers-white", b: "tee-white", score: -2 },
        { a: "ghost", b: "tee-white", score: 9 },
      ]),
      avoid: [["tee-white", "jeans-indigo", "sneakers-white"]],
    });
    expect(c).toContain('"Wedding"');
    expect(c).toContain("feels-like 9°C");
    expect(c).toContain("treat as rainy");
    expect(c).toContain("Outerwear is required");
    expect(c).toContain("Prefers muted colours.");
    expect(c).toContain("jeans-indigo+tee-white (3.0)");
    expect(c).toContain("Disliked pairings: sneakers-white+tee-white (-2.0)");
    expect(c).not.toContain("ghost");
    expect(c).toContain("Avoid repeating");
  });
  it("normalises model output, first look per tier wins", () => {
    expect(
      fromModelOutput({
        looks: [
          { tier: "safe", itemIds: [" a "], why: " Works. " },
          { tier: "safe", itemIds: ["b"], why: "dup" },
          { tier: "wildcard", itemIds: ["c"], why: "Bold." },
        ],
      }),
    ).toEqual([
      { tier: "safe", itemIds: ["a"], reason: "Works." },
      { tier: "wildcard", itemIds: ["c"], reason: "Bold." },
    ]);
  });
});

function fakeGenerate(result: unknown, capture?: (o: GenerateObjectOptions<unknown>) => void): ObjectGenerator {
  return (async (o: GenerateObjectOptions<unknown>) => {
    capture?.(o);
    if (result instanceof Error) throw result;
    return result;
  }) as ObjectGenerator;
}

describe("composeWithAi (no network)", () => {
  it("sends the stylist task with a cached system prompt and a cache breakpoint after the wardrobe", async () => {
    let sent: GenerateObjectOptions<unknown> | undefined;
    const looks = await composeWithAi(
      fakeGenerate({ looks: [{ tier: "safe", itemIds: ["tee-white"], why: "Easy." }] }, (o) => (sent = o)),
      pool,
      ctx,
      {},
      "gemini",
    );
    expect(looks).toEqual([{ tier: "safe", itemIds: ["tee-white"], reason: "Easy." }]);
    expect(sent?.task).toBe("stylist");
    expect(sent?.prefer).toBe("gemini");
    expect(sent?.cacheSystem).toBe(true);
    expect(sent?.system).toBe(stylistSystemPrompt(pool));
    expect(sent?.parts[0]).toMatchObject({ type: "text", cache: true, text: wardrobeBlock(pool) });
    expect(sent?.parts).toHaveLength(2);
  });
  it("propagates provider errors so the caller can fall back to the heuristic", async () => {
    await expect(composeWithAi(fakeGenerate(new AiResponseError("no", "anthropic", "refusal")), pool, ctx)).rejects.toBeInstanceOf(
      AiResponseError,
    );
  });
});
