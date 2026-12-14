import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createAnthropicAdapter, type AnthropicClient } from "./anthropic";
import { createGeminiAdapter, groundingSources, type GeminiClient } from "./gemini";
import { parseJsonAnswer } from "./json-answer";
import { searchWeb, setAiAdaptersForTesting } from "./engine";
import { AiUnavailableError, type WebSearchOptions } from "./types";

const Schema = z.object({ products: z.array(z.object({ url: z.string(), name: z.string() })) });
const opts: WebSearchOptions<z.infer<typeof Schema>> = { task: "shop", system: "sys", prompt: "find shirts", domains: ["myntra.com"], maxSearches: 3, schema: Schema };
const noSleep = { retry: { sleep: async () => {} } };

describe("parseJsonAnswer", () => {
  it("reads the last fenced block, else the widest object", () => {
    expect(parseJsonAnswer('First ```json\n{"products":[]}\n``` then ```json\n{"products":[{"url":"u","name":"n"}]}\n```', Schema)?.products).toHaveLength(1);
    expect(parseJsonAnswer('Here: {"products":[{"url":"u","name":"n"}]} done', Schema)?.products[0].url).toBe("u");
    expect(parseJsonAnswer("no json here", Schema)).toBeNull();
    expect(parseJsonAnswer('{"products":"wrong"}', Schema)).toBeNull();
  });
});

describe("Anthropic web search", () => {
  it("restricts to the store domain, continues after pause_turn and collects result URLs", async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce({
        stop_reason: "pause_turn",
        usage: { server_tool_use: { web_search_requests: 2, web_fetch_requests: 0 } },
        content: [
          { type: "server_tool_use", id: "s1", name: "web_search", input: { query: "navy overshirt" } },
          { type: "web_search_tool_result", tool_use_id: "s1", content: [{ type: "web_search_result", url: "https://www.myntra.com/a/1/buy", title: "A", encrypted_content: "x", page_age: null }] },
        ],
      })
      .mockResolvedValueOnce({
        stop_reason: "end_turn",
        usage: { server_tool_use: { web_search_requests: 1, web_fetch_requests: 0 } },
        content: [
          { type: "web_search_tool_result", tool_use_id: "s2", content: { type: "web_search_tool_result_error", error_code: "max_uses_exceeded" } },
          { type: "text", text: '```json\n{"products":[{"url":"https://www.myntra.com/a/1/buy","name":"Navy overshirt"}]}\n```' },
        ],
      });
    const client = { messages: { create, parse: vi.fn() } } as unknown as AnthropicClient;
    const r = await createAnthropicAdapter(client, { env: {}, ...noSleep }).searchWeb(opts);
    expect(create).toHaveBeenCalledTimes(2);
    const first = create.mock.calls[0][0];
    expect(first.tools).toEqual([{ type: "web_search_20260209", name: "web_search", allowed_domains: ["myntra.com"], max_uses: 3 }]);
    expect(first.model).toBe("claude-sonnet-5-5");
    expect(create.mock.calls[1][0].messages).toHaveLength(2); // the paused assistant turn is sent back
    expect(r).toMatchObject({ provider: "anthropic", searches: 3, sources: [{ url: "https://www.myntra.com/a/1/buy", title: "A" }] });
    expect(r.data?.products[0].name).toBe("Navy overshirt");
  });
});

describe("Gemini web search", () => {
  const response = {
    candidates: [
      {
        finishReason: "STOP",
        content: { parts: [{ text: '{"products":[{"url":"https://www.myntra.com/b/2/buy","name":"Olive chinos"}]}' }] },
        groundingMetadata: {
          webSearchQueries: ["site:myntra.com olive chinos", "site:myntra.com navy blazer"],
          groundingChunks: [
            { web: { uri: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc", title: "myntra.com" } },
            { web: { uri: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/def", title: "ajio.com" } },
            { web: { uri: "https://www.myntra.com/c/3/buy", title: "myntra.com" } },
          ],
        },
      },
    ],
  };

  it("uses the googleSearch tool and resolves grounding redirects to store URLs only", async () => {
    const generateContent = vi.fn().mockResolvedValue(response);
    const resolveRedirect = vi.fn(async (u: string) => (u.endsWith("abc") ? "https://www.myntra.com/b/2/buy" : "https://www.ajio.com/x"));
    const r = await createGeminiAdapter({ models: { generateContent } } as unknown as GeminiClient, { env: {}, resolveRedirect, ...noSleep }).searchWeb(opts);
    const req = generateContent.mock.calls[0][0];
    expect(req.config.tools).toEqual([{ googleSearch: {} }]);
    expect(req.contents[0].parts[0].text).toContain("site:myntra.com");
    expect(resolveRedirect).toHaveBeenCalledTimes(1); // the ajio chunk is skipped by its title
    expect(r.sources.map((s) => s.url)).toEqual(["https://www.myntra.com/b/2/buy", "https://www.myntra.com/c/3/buy"]);
    expect(r).toMatchObject({ provider: "gemini", searches: 2 });
    expect(r.data?.products[0].name).toBe("Olive chinos");
  });

  it("groundingSources caps and filters", async () => {
    const out = await groundingSources(response as never, ["myntra.com"], async () => null, 5);
    expect(out.map((s) => s.url)).toEqual(["https://www.myntra.com/c/3/buy"]);
  });
});

describe("engine", () => {
  afterEach(() => {
    setAiAdaptersForTesting(null);
    vi.unstubAllEnvs();
  });
  it("routes to the configured provider and needs a key", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("GOOGLE_API_KEY", "");
    await expect(searchWeb(opts)).rejects.toBeInstanceOf(AiUnavailableError);
    vi.stubEnv("GEMINI_API_KEY", "g");
    const searchWebFake = vi.fn(async () => ({ data: null, sources: [], provider: "gemini" as const, searches: 0 }));
    setAiAdaptersForTesting({ gemini: { generateObject: vi.fn(), generateText: vi.fn(), searchWeb: searchWebFake } as never });
    await searchWeb(opts);
    expect(searchWebFake).toHaveBeenCalledOnce();
  });
});
