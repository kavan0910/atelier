/**
 * Anthropic adapter (Claude Sonnet 5.5 / Haiku 5.5) — structured output via `messages.parse` + zod.
 * Rules for these models: no temperature/top_p, no `thinking: disabled`, no budget_tokens, no prefill.
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { TASK_EFFORT, TASK_TIMEOUT_MS, anthropicModel, type Env } from "./config";
import { withRetry, type RetryOptions } from "./retry";
import { parseJsonAnswer } from "./json-answer";
import { addTokens, anthropicTokens, emitAiUsage, type AiTokenCounts, type AiUsageKind } from "./usage";
import {
  AiRequestError,
  AiResponseError,
  type AiPart,
  type GenerateObjectOptions,
  type GenerateTextOptions,
  type WebSearchOptions,
  type WebSearchResult,
  type WebSource,
} from "./types";

const P = "anthropic";

/** The slice of the SDK client we use (lets tests inject a fake). */
export type AnthropicClient = Pick<Anthropic, "messages">;

export function createAnthropicClient(apiKey: string): AnthropicClient {
  // Retries are handled by withRetry so behaviour matches across providers.
  return new Anthropic({ apiKey, maxRetries: 0 });
}

export function toAnthropicContent(parts: AiPart[]): Anthropic.ContentBlockParam[] {
  return parts.map((p): Anthropic.ContentBlockParam =>
    p.type === "text"
      ? { type: "text", text: p.text, ...(p.cache ? { cache_control: { type: "ephemeral" as const } } : {}) }
      : { type: "image", source: { type: "base64", media_type: p.mediaType, data: p.data } },
  );
}

function systemBlock(system: string, cache?: boolean): string | Anthropic.TextBlockParam[] {
  return cache ? [{ type: "text", text: system, cache_control: { type: "ephemeral" } }] : system;
}

/** Map SDK errors to provider-neutral ones. Messages never include request payloads or keys. */
export function mapAnthropicError(e: unknown): unknown {
  if (e instanceof AiResponseError || e instanceof AiRequestError) return e;
  if (e instanceof Anthropic.APIConnectionTimeoutError) return new AiRequestError("Claude took too long to respond.", P, "timeout");
  if (e instanceof Anthropic.APIConnectionError) return new AiRequestError("Couldn't reach the Anthropic API.", P, "network");
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError)
    return new AiRequestError("The Anthropic API key was rejected.", P, "auth", e.status);
  if (e instanceof Anthropic.RateLimitError) return new AiRequestError("Claude is rate limited right now.", P, "rate_limit", 429);
  if (e instanceof Anthropic.InternalServerError) return new AiRequestError(`Anthropic server error (${e.status}).`, P, "server", e.status);
  if (e instanceof Anthropic.BadRequestError || e instanceof Anthropic.UnprocessableEntityError || e instanceof Anthropic.NotFoundError)
    return new AiRequestError(`Anthropic rejected the request (${e.status}).`, P, "bad_request", e.status);
  if (e instanceof Anthropic.APIError) {
    const status = typeof e.status === "number" ? e.status : undefined;
    return new AiRequestError(`Anthropic request failed (${status ?? "network"}).`, P, status && status >= 500 ? "server" : "unknown", status);
  }
  return e;
}

export type AnthropicAdapterOptions = { env?: Env; retry?: RetryOptions };

export function createAnthropicAdapter(client: AnthropicClient, opts: AnthropicAdapterOptions = {}) {
  const env = opts.env ?? process.env;
  type Meta = { task: string; model: string; kind: AiUsageKind; retries?: number };
  type Reported = { usage?: Parameters<typeof anthropicTokens>[0] & { server_tool_use?: { web_search_requests?: number } | null } };
  /** One provider call (shared retry policy), reported to the usage meter once it settles. */
  const call = async <R extends Reported>(meta: Meta, fn: () => Promise<R>, report = true): Promise<R> => {
    const retry = meta.retries == null ? opts.retry : { ...opts.retry, retries: meta.retries };
    try {
      const msg = await withRetry(async () => {
        try {
          return await fn();
        } catch (e) {
          throw mapAnthropicError(e);
        }
      }, retry);
      if (report) emitAiUsage({ provider: P, task: meta.task, model: meta.model, kind: meta.kind, ok: true, tokens: anthropicTokens(msg?.usage) });
      return msg;
    } catch (e) {
      emitAiUsage({ provider: P, task: meta.task, model: meta.model, kind: meta.kind, ok: false, tokens: null });
      throw e;
    }
  };

  async function generateObject<T>(o: GenerateObjectOptions<T>): Promise<T> {
    const model = o.model ?? anthropicModel(o.task, env);
    const msg = await call({ task: o.task, model, kind: "text", retries: o.retries }, () =>
      client.messages.parse(
        {
          model,
          max_tokens: o.maxTokens ?? 8192,
          system: systemBlock(o.system, o.cacheSystem),
          messages: [{ role: "user", content: toAnthropicContent(o.parts) }],
          // zodOutputFormat's generic is tied to the SDK's zod typings; our schema is a plain ZodType<T>.
          output_config: { format: zodOutputFormat(o.schema as never), effort: TASK_EFFORT[o.task] },
        },
        { timeout: TASK_TIMEOUT_MS[o.task], maxRetries: 0 },
      ),
    );
    if (msg.stop_reason === "refusal") throw new AiResponseError("Claude declined this request.", P, "refusal");
    if (msg.stop_reason === "max_tokens") throw new AiResponseError("Claude's answer was cut off.", P, "truncated");
    if (msg.parsed_output == null) throw new AiResponseError("Claude's answer couldn't be read.", P, "invalid");
    // parse() already validated against the schema; re-check so transforms/refinements always apply.
    const checked = o.schema.safeParse(msg.parsed_output);
    if (!checked.success) throw new AiResponseError("Claude's answer didn't match the expected shape.", P, "invalid");
    return checked.data;
  }

  async function generateText(o: GenerateTextOptions): Promise<string> {
    const model = o.model ?? anthropicModel(o.task, env);
    const msg = await call({ task: o.task, model, kind: "text", retries: o.retries }, () =>
      client.messages.create(
        {
          model,
          max_tokens: o.maxTokens ?? 4000,
          system: systemBlock(o.system, o.cacheSystem),
          messages: [{ role: "user", content: toAnthropicContent(o.parts) }],
          output_config: { effort: TASK_EFFORT[o.task] },
        },
        { timeout: TASK_TIMEOUT_MS[o.task], maxRetries: 0 },
      ),
    );
    if (msg.stop_reason === "refusal") throw new AiResponseError("Claude declined this request.", P, "refusal");
    const text = msg.content
      .map((b) => (b.type === "text" ? b.text : ""))
      .join("")
      .trim();
    if (!text) throw new AiResponseError("Claude returned an empty answer.", P, "empty");
    return text;
  }

  /**
   * Server-side web search (`web_search_20260209`, restricted with `allowed_domains`). Long searches may stop with
   * `pause_turn`; the turn is continued (at most twice). Result URLs come from the search result blocks, so they are
   * real pages even when the model's JSON answer is missing or partial.
   */
  async function searchWeb<T>(o: WebSearchOptions<T>): Promise<WebSearchResult<T>> {
    const messages: Anthropic.MessageParam[] = [{ role: "user", content: o.prompt }];
    const tools: Anthropic.ToolUnion[] = [{ type: "web_search_20260209", name: "web_search", allowed_domains: o.domains, max_uses: Math.max(1, o.maxSearches) }];
    const sources: WebSource[] = [];
    let searches = 0;
    let lastText = "";
    const model = anthropicModel(o.task, env);
    let tokens: AiTokenCounts | null = null;
    for (let turn = 0; turn < 3; turn++) {
      // Each turn is billed; the search is reported once, with every turn's tokens and searches summed.
      const msg = await call({ task: o.task, model, kind: "search" }, () =>
        client.messages.create(
          {
            model,
            max_tokens: o.maxTokens ?? 8000,
            system: o.system,
            messages,
            tools,
            output_config: { effort: TASK_EFFORT[o.task] },
          },
          { timeout: TASK_TIMEOUT_MS[o.task], maxRetries: 0 },
        ),
        false,
      );
      tokens = addTokens(tokens, anthropicTokens(msg.usage));
      searches += msg.usage?.server_tool_use?.web_search_requests ?? 0;
      let text = "";
      for (const b of msg.content) {
        if (b.type === "text") text += b.text;
        // Errors arrive as an object (HTTP 200); results as a list.
        if (b.type === "web_search_tool_result" && Array.isArray(b.content)) for (const r of b.content) sources.push({ url: r.url, title: r.title });
      }
      if (text.trim()) lastText = text;
      if (msg.stop_reason === "refusal") throw new AiResponseError("Claude declined this request.", P, "refusal");
      if (msg.stop_reason === "pause_turn") {
        messages.push({ role: "assistant", content: msg.content });
        continue;
      }
      break;
    }
    emitAiUsage({ provider: P, task: o.task, model, kind: "search", ok: true, tokens, searches });
    return { data: lastText ? parseJsonAnswer(lastText, o.schema) : null, sources, provider: "anthropic", searches };
  }

  return { generateObject, generateText, searchWeb };
}
