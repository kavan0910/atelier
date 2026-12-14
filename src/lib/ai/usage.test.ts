import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createGeminiAdapter, type GeminiClient } from "./gemini";
import { createAnthropicAdapter, type AnthropicClient } from "./anthropic";
import { generateObject, generateText, setAiAdaptersForTesting, setAiCacheStore } from "./engine";
import { estimateCost, priceTable } from "./pricing";
import { geminiTokens, setAiUsageSink, withAiUser, type AiUsageEvent } from "./usage";
import { summarizeUsage } from "./usage-summary";
import { geminiModel } from "./config";

const noSleep = { retry: { sleep: async () => {} } };

let events: AiUsageEvent[];
beforeEach(() => {
  events = [];
  setAiUsageSink((e) => events.push(e));
});
afterEach(() => {
  setAiUsageSink(null);
  setAiCacheStore(null);
  setAiAdaptersForTesting(null);
  vi.unstubAllEnvs();
});

const png = Buffer.from("png").toString("base64");
// What the coordinator saw from gemini-3.1-flash-lite-image at 1K with two reference images.
const liteUsage = {
  promptTokenCount: 2300,
  promptTokensDetails: [
    { modality: "TEXT", tokenCount: 60 },
    { modality: "IMAGE", tokenCount: 2240 },
  ],
  candidatesTokenCount: 1307,
  candidatesTokensDetails: [{ modality: "IMAGE", tokenCount: 1120 }],
  thoughtsTokenCount: 190,
};

function imageClient(usageMetadata?: unknown, fail?: Error): GeminiClient {
  return {
    models: {
      generateContent: (async () => {
        if (fail) throw fail;
        return { usageMetadata, candidates: [{ finishReason: "STOP", content: { parts: [{ inlineData: { mimeType: "image/png", data: png } }] } }] };
      }) as never,
    },
  };
}

describe("usage meter", () => {
  it("records each Gemini image call with its real token counts, model, size and user", async () => {
    const a = createGeminiAdapter(imageClient(liteUsage), { env: {} });
    await withAiUser("u1", () =>
      a.generatePortrait({ parts: [{ type: "text", text: "go" }, { type: "image", mediaType: "image/jpeg", data: "AA==" }], imageSize: "1K", model: "gemini-3.1-flash-lite-image" }),
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ provider: "gemini", task: "portrait", model: "gemini-3.1-flash-lite-image", kind: "image", imageSize: "1K", ok: true, userId: "u1", images: 1 });
    expect(events[0].tokens).toEqual({ inputText: 60, inputImage: 2240, cacheRead: 0, cacheWrite: 0, outputText: 187, outputImage: 1120, thoughts: 190 });
    // $0.25/M in, $1.50/M text+thinking out, $30/M image out.
    const expected = (2300 * 0.25 + (187 + 190) * 1.5 + 1120 * 30) / 1e6;
    expect(estimateCost(events[0])).toBeCloseTo(expected, 8);
    expect(estimateCost(events[0])).toBeGreaterThan(0.034);
  });

  it("falls back to a per-image price when a response carries no usage, and failed calls cost nothing", async () => {
    await createGeminiAdapter(imageClient(undefined), { env: {} }).generatePortrait({ parts: [{ type: "image", mediaType: "image/jpeg", data: "AA==" }], imageSize: "2K" });
    expect(events[0].tokens).toBeNull();
    expect(estimateCost(events[0])).toBeCloseTo(0.1, 5);
    await expect(
      createGeminiAdapter(imageClient(undefined, new Error("boom")), { ...noSleep, env: {} }).generatePortrait({ parts: [{ type: "image", mediaType: "image/jpeg", data: "AA==" }] }),
    ).rejects.toThrow();
    expect(events[1]).toMatchObject({ ok: false });
    expect(estimateCost(events[1])).toBe(0);
  });

  it("splits Gemini usage without details: image calls count output as image tokens", () => {
    expect(geminiTokens({ promptTokenCount: 10, candidatesTokenCount: 1120 }, "image")).toMatchObject({ inputText: 10, outputImage: 1120, outputText: 0 });
    expect(geminiTokens({ promptTokenCount: 10, candidatesTokenCount: 50 }, "text")).toMatchObject({ outputText: 50, outputImage: 0 });
    expect(geminiTokens(undefined, "text")).toBeNull();
  });

  it("records Anthropic calls with cache reads", async () => {
    const client = {
      messages: {
        create: async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }], usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 1000 } }),
      },
    } as unknown as AnthropicClient;
    await createAnthropicAdapter(client, { env: {} }).generateText({ task: "taste", system: "s", parts: [{ type: "text", text: "x" }] });
    expect(events[0]).toMatchObject({ provider: "anthropic", task: "taste", model: "claude-sonnet-5-5", kind: "text", ok: true });
    expect(estimateCost(events[0])).toBeCloseTo((100 * 3 + 1000 * 0.3 + 20 * 15) / 1e6, 8);
  });

  it("prices are overridable with ATELIER_AI_PRICES", () => {
    const t = priceTable({ ATELIER_AI_PRICES: '{"gemini-3.1-flash-image":{"outImage":10},"new-model":{"in":1,"out":2}}' });
    expect(t["gemini-3.1-flash-image"].outImage).toBe(10);
    expect(t["gemini-3.1-flash-image"].in).toBe(0.5);
    expect(t["new-model"]).toMatchObject({ in: 1, out: 2 });
    expect(priceTable({ ATELIER_AI_PRICES: "not json" })["gemini-3.1-flash-image"].outImage).toBe(60);
  });

  it("rolls up the month: images, text calls, estimated total, biggest cost first", () => {
    const tokens = null;
    const s = summarizeUsage(
      [
        { provider: "gemini", task: "portrait", model: "gemini-3.1-flash-image", kind: "image", imageSize: "1K", ok: true, tokens, images: 1, searches: null },
        { provider: "gemini", task: "portrait", model: "gemini-3.1-flash-lite-image", kind: "image", imageSize: "1K", ok: true, tokens, images: 1, searches: null },
        { provider: "gemini", task: "facing", model: "gemini-3.1-flash-lite", kind: "text", imageSize: null, ok: true, tokens, images: null, searches: null },
        { provider: "gemini", task: "stylist", model: "gemini-3.8-flash", kind: "text", imageSize: null, ok: true, tokens, images: null, searches: null },
        { provider: "gemini", task: "portrait", model: "gemini-3.1-flash-image", kind: "image", imageSize: "1K", ok: false, tokens, images: null, searches: null },
      ],
      0,
    );
    expect(s).toMatchObject({ images: 2, textCalls: 2, failed: 1 });
    expect(s.costUsd).toBeCloseTo(0.067 + 0.034 + 0.0005 + 0.004, 6);
    expect(s.lines[0]).toMatchObject({ key: "portrait", calls: 2 });
  });
});

describe("cheap text routing", () => {
  it("tagging, outfit split, facing and calendar use the cheap model; the rest keep theirs", () => {
    for (const t of ["tagger", "outfit-split", "facing", "calendar"] as const) expect(geminiModel(t, {})).toBe("gemini-3.1-flash-lite");
    for (const t of ["stylist", "critique", "packing", "taste", "gap", "shop"] as const) expect(geminiModel(t, {})).toBe("gemini-3.8-flash");
  });
});

describe("response cache", () => {
  const Schema = z.object({ facing: z.string() });
  function setup() {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.stubEnv("GEMINI_API_KEY", "g");
    vi.stubEnv("AI_PROVIDER", "");
    const gemini = {
      generateObject: vi.fn(async () => ({ facing: "left" })),
      generateText: vi.fn(async () => "a profile"),
    };
    setAiAdaptersForTesting({ gemini: gemini as never });
    const store = new Map<string, { value: unknown; expiresAt: number }>();
    setAiCacheStore({
      get: (k, now) => {
        const r = store.get(k);
        return r && r.expiresAt > now ? r.value : undefined;
      },
      set: (k, _t, value, expiresAt) => void store.set(k, { value, expiresAt }),
    });
    return { gemini, store };
  }
  const img = { type: "image" as const, mediaType: "image/jpeg" as const, data: "AAAA" };

  it("an identical request is answered from the cache (0 calls); a different image is a new call", async () => {
    const { gemini } = setup();
    const o = { task: "facing" as const, system: "s", schema: Schema, parts: [{ type: "text" as const, text: "which way" }, img] };
    expect(await generateObject(o)).toEqual({ facing: "left" });
    expect(await generateObject(o)).toEqual({ facing: "left" });
    expect(gemini.generateObject).toHaveBeenCalledTimes(1);
    await generateObject({ ...o, parts: [o.parts[0], { ...img, data: "BBBB" }] });
    expect(gemini.generateObject).toHaveBeenCalledTimes(2);
  });

  it("concurrent identical requests share one call; cache: false always calls", async () => {
    const { gemini } = setup();
    const o = { task: "taste" as const, system: "s", parts: [{ type: "text" as const, text: "feedback" }] };
    await Promise.all([generateText(o), generateText(o), generateText(o)]);
    expect(gemini.generateText).toHaveBeenCalledTimes(1);
    await generateText({ ...o, cache: false });
    expect(gemini.generateText).toHaveBeenCalledTimes(2);
  });

  it("ATELIER_AI_CACHE=0 turns it off", async () => {
    const { gemini } = setup();
    vi.stubEnv("ATELIER_AI_CACHE", "0");
    const o = { task: "gap" as const, system: "s", parts: [{ type: "text" as const, text: "x" }] };
    await generateText(o);
    await generateText(o);
    expect(gemini.generateText).toHaveBeenCalledTimes(2);
  });
});
