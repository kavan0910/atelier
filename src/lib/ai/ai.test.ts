import { afterEach, describe, expect, it, vi } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import { ApiError } from "@google/genai";
import { z } from "zod";
import { anthropicModel, configuredProviders, geminiModel, resolveImageProvider, resolveProvider, type Env } from "./config";
import { createAnthropicAdapter, mapAnthropicError, type AnthropicClient } from "./anthropic";
import { createGeminiAdapter, mapGeminiError, toGeminiSchema, type GeminiClient } from "./gemini";
import { createFashnAdapter } from "./fashn";
import { withRetry } from "./retry";
import { aiStatus, generateObject, generateTryOn, setAiAdaptersForTesting } from "./engine";
import { AiRequestError, AiResponseError, AiUnavailableError, type AiPart } from "./types";
import { TagSchema } from "../wardrobe/schemas";

const noSleep = { retry: { sleep: async () => {} } };
const img: AiPart & { type: "image" } = { type: "image", mediaType: "image/jpeg", data: "AAAA" };
const Small = z.object({ name: z.string().min(1), n: z.number().int() });

// ---------------------------------------------------------------- selection
describe("provider selection", () => {
  const A = { ANTHROPIC_API_KEY: "a" };
  const G = { GEMINI_API_KEY: "g" };
  const F = { FASHN_API_KEY: "f" };
  const cases: [string, Env, Parameters<typeof resolveProvider>[0], "anthropic" | "gemini" | null][] = [
    ["no keys", {}, undefined, null],
    ["anthropic only", A, undefined, "anthropic"],
    ["gemini only", G, undefined, "gemini"],
    ["both → anthropic", { ...A, ...G }, undefined, "anthropic"],
    ["both + prefer gemini", { ...A, ...G }, "gemini", "gemini"],
    ["both + env gemini", { ...A, ...G, AI_PROVIDER: "gemini" }, undefined, "gemini"],
    ["prefer beats env", { ...A, ...G, AI_PROVIDER: "gemini" }, "anthropic", "anthropic"],
    ["prefer auto defers to env", { ...A, ...G, AI_PROVIDER: "Gemini" }, "auto", "gemini"],
    ["prefer unconfigured falls back", G, "anthropic", "gemini"],
    ["env unconfigured falls back", A, undefined, "anthropic"],
    ["env junk ignored", { ...G, AI_PROVIDER: "openai" }, undefined, "gemini"],
    ["blank key is unset", { ANTHROPIC_API_KEY: "  ", ...G }, undefined, "gemini"],
    ["GOOGLE_API_KEY counts as gemini", { GOOGLE_API_KEY: "x" }, undefined, "gemini"],
  ];
  it.each(cases)("text: %s", (_n, env, prefer, want) => expect(resolveProvider(prefer, env)).toBe(want));

  const img: [string, Env, Parameters<typeof resolveImageProvider>[0], "gemini" | "fashn" | null][] = [
    ["anthropic only → none", A, undefined, null],
    ["gemini", { ...A, ...G }, undefined, "gemini"],
    ["fashn only", { ...A, ...F }, undefined, "fashn"],
    ["both → gemini", { ...G, ...F }, undefined, "gemini"],
    ["prefer fashn", { ...G, ...F }, "fashn", "fashn"],
    ["TRYON_PROVIDER fashn", { ...G, ...F, TRYON_PROVIDER: "fashn" }, undefined, "fashn"],
    ["AI_PROVIDER=anthropic doesn't block images", { ...A, ...G, AI_PROVIDER: "anthropic" }, undefined, "gemini"],
    ["prefer unconfigured falls back", G, "fashn", "gemini"],
  ];
  it.each(img)("image: %s", (_n, env, prefer, want) => expect(resolveImageProvider(prefer, env)).toBe(want));

  it("reports configured keys as booleans only", () => {
    expect(configuredProviders({ ...A, ...F })).toEqual({ anthropic: true, gemini: false, fashn: true });
  });

  it("chooses per-task models with env overrides", () => {
    expect(anthropicModel("stylist", {})).toBe("claude-sonnet-5-5");
    expect(anthropicModel("tagger", {})).toBe("claude-haiku-5-5");
    expect(anthropicModel("outfit-split", { ANTHROPIC_TAGGER_MODEL: "x" })).toBe("x");
    expect(anthropicModel("critique", { ANTHROPIC_STYLIST_MODEL: "y" })).toBe("y");
    expect(geminiModel("packing", { GEMINI_TEXT_MODEL: "g-pro" })).toBe("g-pro");
    expect(geminiModel("tagger", { GEMINI_CHEAP_MODEL: "g-cheap" })).toBe("g-cheap");
    expect(geminiModel("facing", {})).toBe("gemini-3.1-flash-lite");
    expect(geminiModel("calendar", {})).toBe("gemini-3.1-flash-lite");
    expect(geminiModel("critique", {})).toBe("gemini-3.8-flash");
    expect(geminiModel("tagger", {})).not.toBe(geminiModel("stylist", {}));
  });
});

describe("engine routing", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    setAiAdaptersForTesting(null);
  });
  function stubKeys(keys: Partial<Record<"ANTHROPIC_API_KEY" | "GEMINI_API_KEY" | "FASHN_API_KEY", string>>) {
    for (const k of ["ANTHROPIC_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "FASHN_API_KEY", "AI_PROVIDER", "TRYON_PROVIDER"]) vi.stubEnv(k, "");
    for (const [k, v] of Object.entries(keys)) vi.stubEnv(k, v);
  }

  it("throws a helpful AiUnavailableError for try-on with only an Anthropic key", async () => {
    stubKeys({ ANTHROPIC_API_KEY: "a" });
    await expect(generateTryOn({ person: img, garments: [] })).rejects.toThrow(/Try-on needs a Gemini or FASHN key/);
    expect(aiStatus()).toEqual({ text: "anthropic", image: null, configured: { anthropic: true, gemini: false, fashn: false } });
  });

  it("throws AiUnavailableError for text with no keys", async () => {
    stubKeys({});
    await expect(generateObject({ task: "tagger", system: "s", parts: [], schema: Small })).rejects.toBeInstanceOf(AiUnavailableError);
  });

  it("routes to the preferred configured adapter", async () => {
    stubKeys({ ANTHROPIC_API_KEY: "a", GEMINI_API_KEY: "g" });
    const anthropic = { generateObject: vi.fn(async () => "A"), generateText: vi.fn() };
    const gemini = { generateObject: vi.fn(async () => "G"), generateText: vi.fn(), generateTryOn: vi.fn(), generatePortrait: vi.fn() };
    setAiAdaptersForTesting({ anthropic: anthropic as never, gemini: gemini as never });
    const base = { task: "stylist" as const, system: "s", parts: [], schema: z.string() };
    expect(await generateObject(base)).toBe("A");
    expect(await generateObject({ ...base, prefer: "gemini" })).toBe("G");
    expect(aiStatus({ text: "gemini" }).text).toBe("gemini");
  });
});

// ---------------------------------------------------------------- zod → Gemini schema
describe("toGeminiSchema", () => {
  it("drops unsupported keywords and keeps structure", () => {
    const s = toGeminiSchema(z.object({ hex: z.string().regex(/^#/).min(1).max(7), kind: z.literal("x"), when: z.iso.datetime(), mail: z.email() }));
    const json = JSON.stringify(s);
    expect(json).not.toMatch(/"\$schema"|"pattern"|"minLength"|"maxLength"|"const"/);
    const props = s.properties as Record<string, Record<string, unknown>>;
    expect(props.kind).toEqual({ type: "string", enum: ["x"] });
    expect(props.when.format).toBe("date-time");
    expect(props.mail.format).toBeUndefined();
    expect(s.required).toEqual(["hex", "kind", "when", "mail"]);
    expect(s.propertyOrdering).toEqual(["hex", "kind", "when", "mail"]);
  });

  it("converts the real tagger schema (enums, nullable, descriptions, ints)", () => {
    const s = toGeminiSchema(TagSchema);
    const props = s.properties as Record<string, Record<string, unknown>>;
    expect(s.type).toBe("object");
    expect(props.categoryGroup.enum).toContain("ethnic_top");
    expect(props.warmth.type).toBe("integer");
    expect(props.brand.anyOf).toEqual([{ type: "string" }, { type: "null" }]);
    expect(String(props.brand.description ?? "")).toMatch(/logo/);
    expect((props.colors.items as Record<string, unknown>).propertyOrdering).toEqual(["name", "hex"]);
  });
});

// ---------------------------------------------------------------- Gemini adapter
function geminiFake(response: unknown, capture?: (p: Record<string, unknown>) => void): GeminiClient {
  return {
    models: {
      generateContent: (async (p: Record<string, unknown>) => {
        capture?.(p);
        if (response instanceof Error) throw response;
        return response;
      }) as never,
    },
  };
}
const textResponse = (text: string, finishReason = "STOP") => ({ candidates: [{ finishReason, content: { parts: [{ text: "thinking…", thought: true }, { text }] } }] });

describe("gemini adapter", () => {
  const opts = { task: "tagger" as const, system: "sys", parts: [img, { type: "text" as const, text: "Tag it" }], schema: Small };

  it("sends structured-output config and validates the answer", async () => {
    let sent: Record<string, unknown> = {};
    const out = await createGeminiAdapter(geminiFake(textResponse('{"name":"Kurta","n":2}'), (p) => (sent = p)), { env: {} }).generateObject(opts);
    expect(out).toEqual({ name: "Kurta", n: 2 });
    const config = sent.config as Record<string, unknown>;
    expect(config.responseMimeType).toBe("application/json");
    expect((config.responseJsonSchema as Record<string, unknown>).type).toBe("object");
    expect(config.systemInstruction).toBe("sys");
    expect(config.thinkingConfig).toEqual({ thinkingLevel: "LOW" });
    expect(config).not.toHaveProperty("temperature");
    const parts = (sent.contents as { parts: unknown[] }[])[0].parts;
    expect(parts[0]).toEqual({ inlineData: { mimeType: "image/jpeg", data: "AAAA" } });
  });

  it("omits thinkingLevel for 2.x model overrides", async () => {
    let sent: Record<string, unknown> = {};
    await createGeminiAdapter(geminiFake(textResponse('{"name":"a","n":1}'), (p) => (sent = p)), { env: { GEMINI_CHEAP_MODEL: "gemini-2.5-flash" } }).generateObject(opts);
    expect((sent.config as Record<string, unknown>).thinkingConfig).toBeUndefined();
  });

  it.each([
    ["invalid JSON", textResponse("not json"), "invalid"],
    ["schema mismatch", textResponse('{"name":"","n":1.5}'), "invalid"],
    ["prompt blocked", { promptFeedback: { blockReason: "SAFETY" }, candidates: [] }, "refusal"],
    ["safety finish", textResponse("{}", "SAFETY"), "refusal"],
    ["truncated", textResponse('{"name":', "MAX_TOKENS"), "truncated"],
    ["no candidates", { candidates: [] }, "empty"],
    ["only thoughts", { candidates: [{ finishReason: "STOP", content: { parts: [{ text: "hm", thought: true }] } }] }, "empty"],
  ])("rejects %s", async (_n, response, reason) => {
    const p = createGeminiAdapter(geminiFake(response), { env: {} }).generateObject(opts);
    await expect(p).rejects.toBeInstanceOf(AiResponseError);
    await expect(p).rejects.toMatchObject({ reason, provider: "gemini" });
  });

  it("maps SDK errors and retries once on 429", async () => {
    let calls = 0;
    const client: GeminiClient = {
      models: {
        generateContent: (async () => {
          calls++;
          if (calls === 1) throw new ApiError({ message: "quota", status: 429 });
          return textResponse('{"name":"a","n":1}');
        }) as never,
      },
    };
    expect(await createGeminiAdapter(client, { env: {}, ...noSleep }).generateObject(opts)).toEqual({ name: "a", n: 1 });
    expect(calls).toBe(2);
    expect(mapGeminiError(new ApiError({ message: "x", status: 401 }))).toMatchObject({ kind: "auth" });
    expect(mapGeminiError(new ApiError({ message: "x", status: 503 }))).toMatchObject({ kind: "server" });
    expect(mapGeminiError(new ApiError({ message: "x", status: 400 }))).toMatchObject({ kind: "bad_request" });
  });

  it("returns try-on image bytes with person + garments in the request", async () => {
    let sent: Record<string, unknown> = {};
    const png = Buffer.from("png-bytes").toString("base64");
    const res = await createGeminiAdapter(
      geminiFake({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "Here you go" }, { inlineData: { mimeType: "image/png", data: png } }] } }] }, (p) => (sent = p)),
      { env: { GEMINI_IMAGE_MODEL: "img-model" } },
    ).generateTryOn({ person: img, garments: [{ image: img, description: "ivory kurta", categoryGroup: "ethnic_top" }] });
    expect(res).toEqual({ data: Buffer.from("png-bytes"), mediaType: "image/png", provider: "gemini" });
    expect(sent.model).toBe("img-model");
    const parts = (sent.contents as { parts: { text?: string }[] }[])[0].parts;
    expect(parts).toHaveLength(3);
    expect(parts[0].text).toMatch(/exact person/i);
    expect(parts[0].text).toContain("ivory kurta (ethnic top)");
  });

  it("errors when the image model returns no image", async () => {
    await expect(
      createGeminiAdapter(geminiFake(textResponse("sorry")), { env: {} }).generateTryOn({ person: img, garments: [{ image: img, description: "x", categoryGroup: "top" }] }),
    ).rejects.toMatchObject({ reason: "empty" });
  });
});

// ---------------------------------------------------------------- Anthropic adapter
function anthropicFake(response: unknown, capture?: (p: Record<string, unknown>, o: unknown) => void): AnthropicClient {
  const fn = async (p: Record<string, unknown>, o: unknown) => {
    capture?.(p, o);
    if (response instanceof Error) throw response;
    return response;
  };
  return { messages: { parse: fn, create: fn } } as unknown as AnthropicClient;
}

describe("anthropic adapter", () => {
  const opts = { task: "stylist" as const, system: "sys", parts: [img, { type: "text" as const, text: "wardrobe", cache: true }], schema: Small, cacheSystem: true };

  it("sends structured output without forbidden params, with cache breakpoints", async () => {
    let sent: Record<string, unknown> = {};
    let reqOpts: Record<string, unknown> = {};
    const out = await createAnthropicAdapter(
      anthropicFake({ stop_reason: "end_turn", parsed_output: { name: "a", n: 1 } }, (p, o) => {
        sent = p;
        reqOpts = o as Record<string, unknown>;
      }),
      { env: {} },
    ).generateObject(opts);
    expect(out).toEqual({ name: "a", n: 1 });
    expect(sent.model).toBe("claude-sonnet-5-5");
    for (const k of ["temperature", "top_p", "thinking"]) expect(sent).not.toHaveProperty(k);
    expect((sent.output_config as { effort: string }).effort).toBe("medium");
    expect(sent.system).toEqual([{ type: "text", text: "sys", cache_control: { type: "ephemeral" } }]);
    const content = (sent.messages as { role: string; content: Record<string, unknown>[] }[])[0];
    expect(content.role).toBe("user");
    expect(content.content[0]).toEqual({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "AAAA" } });
    expect(content.content[1]).toMatchObject({ cache_control: { type: "ephemeral" } });
    expect(reqOpts).toMatchObject({ maxRetries: 0 });
    expect(typeof reqOpts.timeout).toBe("number");
  });

  it("uses Haiku for tagging and a plain system string without caching", async () => {
    let sent: Record<string, unknown> = {};
    await createAnthropicAdapter(anthropicFake({ stop_reason: "end_turn", parsed_output: { name: "a", n: 1 } }, (p) => (sent = p)), { env: {} }).generateObject({
      ...opts,
      task: "tagger",
      cacheSystem: false,
    });
    expect(sent.model).toBe("claude-haiku-5-5");
    expect(sent.system).toBe("sys");
  });

  it.each([
    ["refusal", { stop_reason: "refusal", parsed_output: null }, "refusal"],
    ["missing parsed output", { stop_reason: "end_turn", parsed_output: null }, "invalid"],
    ["truncated", { stop_reason: "max_tokens", parsed_output: null }, "truncated"],
  ])("rejects %s", async (_n, response, reason) => {
    await expect(createAnthropicAdapter(anthropicFake(response), { env: {} }).generateObject(opts)).rejects.toMatchObject({ reason, provider: "anthropic" });
  });

  it("generateText joins text blocks and handles refusal", async () => {
    const a = createAnthropicAdapter(anthropicFake({ stop_reason: "end_turn", content: [{ type: "text", text: " Prefers " }, { type: "text", text: "muted. " }] }), { env: {} });
    expect(await a.generateText({ task: "taste", system: "s", parts: [] })).toBe("Prefers muted.");
    await expect(
      createAnthropicAdapter(anthropicFake({ stop_reason: "refusal", content: [] }), { env: {} }).generateText({ task: "taste", system: "s", parts: [] }),
    ).rejects.toMatchObject({ reason: "refusal" });
  });

  it("maps SDK error classes", () => {
    const h = new Headers();
    expect(mapAnthropicError(new Anthropic.RateLimitError(429, {}, "slow", h))).toMatchObject({ kind: "rate_limit", status: 429 });
    expect(mapAnthropicError(new Anthropic.AuthenticationError(401, {}, "no", h))).toMatchObject({ kind: "auth" });
    expect(mapAnthropicError(new Anthropic.BadRequestError(400, {}, "bad", h))).toMatchObject({ kind: "bad_request" });
    expect(mapAnthropicError(new Anthropic.InternalServerError(529, {}, "overloaded", h))).toMatchObject({ kind: "server" });
    expect(mapAnthropicError(new Anthropic.APIConnectionTimeoutError())).toMatchObject({ kind: "timeout" });
    const mapped = mapAnthropicError(new Anthropic.AuthenticationError(401, {}, "invalid x-api-key sk-ant-secret", h)) as Error;
    expect(mapped.message).not.toContain("sk-ant");
  });

  it("retries once on a 5xx, not on a 400", async () => {
    let calls = 0;
    const flaky = {
      messages: {
        parse: async () => {
          calls++;
          if (calls === 1) throw new Anthropic.InternalServerError(500, {}, "boom", new Headers());
          return { stop_reason: "end_turn", parsed_output: { name: "a", n: 1 } };
        },
      },
    } as unknown as AnthropicClient;
    expect(await createAnthropicAdapter(flaky, { env: {}, ...noSleep }).generateObject(opts)).toEqual({ name: "a", n: 1 });
    expect(calls).toBe(2);

    let bad = 0;
    const rejecting = {
      messages: {
        parse: async () => {
          bad++;
          throw new Anthropic.BadRequestError(400, {}, "bad", new Headers());
        },
      },
    } as unknown as AnthropicClient;
    await expect(createAnthropicAdapter(rejecting, { env: {}, ...noSleep }).generateObject(opts)).rejects.toBeInstanceOf(AiRequestError);
    expect(bad).toBe(1);
  });
});

// ---------------------------------------------------------------- retry
describe("withRetry", () => {
  it("retries a retryable error exactly once with backoff", async () => {
    const sleeps: number[] = [];
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls++;
          throw new AiRequestError("busy", "x", "rate_limit", 429);
        },
        { sleep: async (ms) => void sleeps.push(ms), baseDelayMs: 100 },
      ),
    ).rejects.toMatchObject({ kind: "rate_limit" });
    expect(calls).toBe(2);
    expect(sleeps).toHaveLength(1);
    expect(sleeps[0]).toBeGreaterThanOrEqual(150); // rate limits wait ~2× base
  });

  it("does not retry timeouts, auth errors or response errors", async () => {
    for (const err of [new AiRequestError("t", "x", "timeout"), new AiRequestError("a", "x", "auth", 401), new AiResponseError("r", "x", "refusal")]) {
      let calls = 0;
      await expect(
        withRetry(
          async () => {
            calls++;
            throw err;
          },
          { sleep: async () => {} },
        ),
      ).rejects.toBe(err);
      expect(calls).toBe(1);
    }
  });
});

// ---------------------------------------------------------------- FASHN
describe("fashn adapter", () => {
  function fakeFetch(statusSequence: Record<string, unknown>[]) {
    const calls: { url: string; init?: RequestInit }[] = [];
    let run = 0;
    let poll = 0;
    const f = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("/run")) return new Response(JSON.stringify({ id: `pred_${++run}`, error: null }), { status: 200 });
      if (url.includes("/status/")) return new Response(JSON.stringify(statusSequence[Math.min(poll++, statusSequence.length - 1)]), { status: 200 });
      throw new Error("unexpected url");
    }) as typeof fetch;
    return { f, calls };
  }
  const done = (b64: string) => ({ status: "completed", output: [`data:image/png;base64,${b64}`], error: null });

  it("runs, polls and layers supported garments sequentially, skipping shoes", async () => {
    const { f, calls } = fakeFetch([{ status: "processing" }, done(Buffer.from("one").toString("base64")), done(Buffer.from("two").toString("base64"))]);
    const res = await createFashnAdapter({ apiKey: "k", fetch: f, sleep: async () => {} }).generateTryOn({
      person: img,
      garments: [
        { image: img, description: "white tee", categoryGroup: "top" },
        { image: img, description: "loafers", categoryGroup: "footwear" },
        { image: img, description: "jeans", categoryGroup: "bottom" },
      ],
    });
    expect(res).toEqual({ data: Buffer.from("two"), mediaType: "image/png", provider: "fashn" });
    const runs = calls.filter((c) => c.url.endsWith("/run")).map((c) => JSON.parse(String(c.init?.body)));
    expect(runs).toHaveLength(2);
    expect(runs[0]).toMatchObject({ model_name: "tryon-v1.6", inputs: { category: "tops", model_image: "data:image/jpeg;base64,AAAA" } });
    // Second layer is applied on top of the first result.
    expect(runs[1].inputs).toMatchObject({ category: "bottoms", model_image: `data:image/png;base64,${Buffer.from("one").toString("base64")}` });
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe("Bearer k");
  });

  it("rejects when nothing is supported, and surfaces failed predictions", async () => {
    const { f } = fakeFetch([{ status: "failed", error: { name: "PoseError", message: "no pose" } }]);
    const a = createFashnAdapter({ apiKey: "k", fetch: f, sleep: async () => {} });
    await expect(a.generateTryOn({ person: img, garments: [{ image: img, description: "bag", categoryGroup: "bag" }] })).rejects.toBeInstanceOf(AiResponseError);
    await expect(a.generateTryOn({ person: img, garments: [{ image: img, description: "tee", categoryGroup: "top" }] })).rejects.toThrow(/pose/i);
  });

  it("maps HTTP errors", async () => {
    const f = (async () => new Response("{}", { status: 401 })) as unknown as typeof fetch;
    await expect(
      createFashnAdapter({ apiKey: "k", fetch: f, sleep: async () => {} }).generateTryOn({ person: img, garments: [{ image: img, description: "tee", categoryGroup: "top" }] }),
    ).rejects.toMatchObject({ kind: "auth" });
  });
});

describe("Gemini billing errors", () => {
  it("maps 402 to a non-retryable billing error", async () => {
    const { mapGeminiError } = await import("./gemini");
    const e = mapGeminiError(new ApiError({ message: "payment required", status: 402 })) as AiRequestError;
    expect(e).toMatchObject({ kind: "billing", status: 402 });
    expect(e.retryable).toBe(false);
  });
});
