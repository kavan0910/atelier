/**
 * Gemini adapter via @google/genai — structured output (responseJsonSchema), plain text, and try-on
 * through the native image model ("Nano Banana"). Output is always re-validated with the zod schema.
 */
import { ApiError, GoogleGenAI, ThinkingLevel, type GenerateContentConfig, type GenerateContentResponse, type Part } from "@google/genai";
import { z } from "zod";
import { PORTRAIT_TIMEOUT_MS, TASK_EFFORT, TASK_TIMEOUT_MS, TRYON_TIMEOUT_MS, geminiImageModel, geminiModel, geminiPortraitModel, type Effort, type Env } from "./config";
import { withRetry, type RetryOptions } from "./retry";
import {
  AiRequestError,
  AiResponseError,
  type AiPart,
  type GenerateObjectOptions,
  type GenerateTextOptions,
  type PortraitOptions,
  type TryOnOptions,
  type TryOnResult,
  type WebSearchOptions,
  type WebSearchResult,
  type WebSource,
} from "./types";
import { parseJsonAnswer } from "./json-answer";
import { emitAiUsage, geminiTokens, type AiUsageKind } from "./usage";

const P = "gemini";

/** The slice of the SDK client we use (lets tests inject a fake). */
export type GeminiClient = { models: Pick<GoogleGenAI["models"], "generateContent"> };

export function createGeminiClient(apiKey: string): GeminiClient {
  // SDK-level retries off: withRetry handles 429/5xx uniformly across providers.
  return new GoogleGenAI({ apiKey, httpOptions: { retryOptions: { attempts: 1 } } });
}

// ---- zod → Gemini JSON Schema ----

/** JSON Schema keywords Gemini's responseJsonSchema accepts (per the SDK docs). Everything else is dropped. */
const ALLOWED_KEYS = new Set([
  "$id",
  "$defs",
  "$ref",
  "$anchor",
  "type",
  "format",
  "title",
  "description",
  "enum",
  "items",
  "prefixItems",
  "minItems",
  "maxItems",
  "minimum",
  "maximum",
  "anyOf",
  "oneOf",
  "properties",
  "additionalProperties",
  "required",
  "propertyOrdering",
]);
/** String formats Gemini understands; others (email, uri, regex-ish) are dropped. */
const ALLOWED_FORMATS = new Set(["date-time", "date", "time", "enum"]);

function clean(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(clean);
  if (!node || typeof node !== "object") return node;
  const src = node as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(src)) {
    if (key === "const") {
      if (!("enum" in src)) out.enum = [value];
      continue;
    }
    if (!ALLOWED_KEYS.has(key)) continue;
    if (key === "format" && (typeof value !== "string" || !ALLOWED_FORMATS.has(value))) continue;
    if (key === "properties" || key === "$defs") {
      const props: Record<string, unknown> = {};
      for (const [name, sub] of Object.entries((value ?? {}) as Record<string, unknown>)) props[name] = clean(sub);
      out[key] = props;
      if (key === "properties" && !("propertyOrdering" in src)) out.propertyOrdering = Object.keys(props);
      continue;
    }
    if (key === "additionalProperties" && typeof value === "object") {
      out[key] = clean(value);
      continue;
    }
    out[key] = clean(value);
  }
  // zod's safe-integer bounds are noise for the model.
  for (const k of ["minimum", "maximum"] as const) {
    if (typeof out[k] === "number" && Math.abs(out[k] as number) >= Number.MAX_SAFE_INTEGER) delete out[k];
  }
  // `type: ["string", "null"]` (zod nullable) → anyOf, which Gemini documents explicitly.
  if (Array.isArray(out.type)) {
    const { type, description, title, ...rest } = out;
    return {
      ...(title !== undefined ? { title } : {}),
      ...(description !== undefined ? { description } : {}),
      anyOf: (type as string[]).map((t) => (t === "null" ? { type: "null" } : { type: t, ...rest })),
    };
  }
  return out;
}

/** Convert a zod v4 schema to the JSON Schema subset Gemini's structured output accepts. */
export function toGeminiSchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { target: "draft-2020-12", io: "output", unrepresentable: "any" });
  return clean(json) as Record<string, unknown>;
}

// ---- helpers ----

export function toGeminiParts(parts: AiPart[]): Part[] {
  return parts.map((p): Part => (p.type === "text" ? { text: p.text } : { inlineData: { mimeType: p.mediaType, data: p.data } }));
}

const LEVEL: Record<Effort, ThinkingLevel> = { low: ThinkingLevel.LOW, medium: ThinkingLevel.MEDIUM, high: ThinkingLevel.HIGH };

/** thinkingLevel is a Gemini 3+ control; 2.x models (possible via env override) reject it. */
function thinkingFor(model: string, effort: Effort): GenerateContentConfig["thinkingConfig"] {
  return /^gemini-(1|2)\./.test(model) ? undefined : { thinkingLevel: LEVEL[effort] };
}

const REFUSAL_FINISH = new Set([
  "SAFETY",
  "RECITATION",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
  "IMAGE_SAFETY",
  "IMAGE_PROHIBITED_CONTENT",
  "IMAGE_RECITATION",
]);

/** Throw AiResponseError for blocked / refused / truncated responses. */
export function checkGeminiResponse(res: GenerateContentResponse, allowTruncated = false): void {
  if (res.promptFeedback?.blockReason) throw new AiResponseError("Gemini declined this request.", P, "refusal");
  const cand = res.candidates?.[0];
  if (!cand) throw new AiResponseError("Gemini returned no answer.", P, "empty");
  const reason = cand.finishReason as string | undefined;
  if (reason && REFUSAL_FINISH.has(reason)) throw new AiResponseError("Gemini declined this request.", P, "refusal");
  if (reason === "MAX_TOKENS" && !allowTruncated) throw new AiResponseError("Gemini's answer was cut off.", P, "truncated");
}

/** Visible (non-thought) text of the first candidate. */
export function responseText(res: GenerateContentResponse): string {
  const parts = res.candidates?.[0]?.content?.parts ?? [];
  return parts
    .filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text)
    .join("")
    .trim();
}

/** Parse + validate a structured response against the zod schema. */
export function parseGeminiObject<T>(res: GenerateContentResponse, schema: z.ZodType<T>): T {
  checkGeminiResponse(res);
  const text = responseText(res);
  if (!text) throw new AiResponseError("Gemini returned an empty answer.", P, "empty");
  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    throw new AiResponseError("Gemini's answer wasn't valid JSON.", P, "invalid");
  }
  const checked = schema.safeParse(json);
  if (!checked.success) throw new AiResponseError("Gemini's answer didn't match the expected shape.", P, "invalid");
  return checked.data;
}

export function mapGeminiError(e: unknown): unknown {
  if (e instanceof AiResponseError || e instanceof AiRequestError) return e;
  if (e instanceof ApiError) {
    const s = e.status;
    if (s === 401 || s === 403) return new AiRequestError("The Gemini API key was rejected.", P, "auth", s);
    // 402: the key's Google account has no credit left or no billing set up. Not retryable.
    if (s === 402) return new AiRequestError("The Gemini account has no credit left.", P, "billing", s);
    if (s === 429) return new AiRequestError("Gemini is rate limited right now.", P, "rate_limit", s);
    if (s >= 500) return new AiRequestError(`Gemini server error (${s}).`, P, "server", s);
    if (s === 408) return new AiRequestError("Gemini took too long to respond.", P, "timeout", s);
    if (s >= 400) return new AiRequestError(`Gemini rejected the request (${s}).`, P, "bad_request", s);
    return new AiRequestError(`Gemini request failed (${s}).`, P, "unknown", s);
  }
  if (e instanceof Error) {
    if (e.name === "AbortError" || e.name === "TimeoutError" || /timed? ?out/i.test(e.message))
      return new AiRequestError("Gemini took too long to respond.", P, "timeout");
    if (e instanceof TypeError && /fetch/i.test(e.message)) return new AiRequestError("Couldn't reach the Gemini API.", P, "network");
  }
  return e;
}

// ---- try-on prompt ----

export function tryOnPrompt(garments: TryOnOptions["garments"]): string {
  const list = garments.map((g, i) => `  ${i + 2}. ${g.description} (${g.categoryGroup.replace(/_/g, " ")})`).join("\n");
  return `Virtual try-on. Image 1 is a photo of a real person. Images 2–${garments.length + 1} are clothing items, listed in wearing order (base layers first):
${list}

Edit image 1 so this exact person is wearing exactly these garments, and nothing else changes.
- Preserve the person's identity exactly: face, facial features, skin tone, hair, body shape and proportions, hands.
- Preserve the pose, camera angle, framing, lighting and the entire background.
- Reproduce each garment faithfully: colour, pattern, print, embroidery, texture, length, neckline, sleeves and fit as shown. Do not invent logos, text or details.
- Replace only the clothing the new garments cover; keep any visible clothing that none of the new garments replace.
- Layer naturally in the order given (outerwear over tops, drapes like a dupatta over the outfit), with realistic folds, drape and shadows.
- Photorealistic, natural photograph quality. Return one image only.`;
}

/** First generated image of a response, or a typed error. */
function imageFrom(res: GenerateContentResponse): TryOnResult {
  checkGeminiResponse(res, true);
  const image = res.candidates?.[0]?.content?.parts?.find((p) => !p.thought && p.inlineData?.data)?.inlineData;
  if (!image?.data) throw new AiResponseError("Gemini didn't return an image. Try a clearer, full-length photo.", P, "empty");
  return { data: Buffer.from(image.data, "base64"), mediaType: image.mimeType ?? "image/png", provider: P };
}

// ---- web search (Google Search grounding) ----

const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
};
export const onDomain = (host: string, domains: readonly string[]) => domains.some((d) => host === d || host.endsWith(`.${d}`));

/**
 * Grounding chunks carry Google redirect links (vertexaisearch.cloud.google.com/grounding-api-redirect/...), not
 * the page URL; the chunk title is the site's domain. One manual hop reads the real URL from the Location header.
 */
export async function resolveGroundingRedirect(uri: string, timeoutMs = 5000): Promise<string | null> {
  try {
    const u = new URL(uri);
    if (u.protocol !== "https:" || !/(^|\.)vertexaisearch\.cloud\.google\.com$/.test(u.hostname)) return /^https?:$/.test(u.protocol) ? uri : null;
    const res = await fetch(u, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(timeoutMs), credentials: "omit", cache: "no-store" });
    const loc = res.headers.get("location");
    return loc ? new URL(loc, u).toString() : null;
  } catch {
    return null;
  }
}

/** Real page URLs for the grounding chunks whose title or URL is on one of `domains` (at most `max`). */
export async function groundingSources(res: GenerateContentResponse, domains: readonly string[], resolve = resolveGroundingRedirect, max = 12): Promise<WebSource[]> {
  const chunks = res.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const out: WebSource[] = [];
  for (const c of chunks) {
    if (out.length >= max) break;
    const uri = c.web?.uri, title = c.web?.title ?? "";
    if (!uri) continue;
    const direct = hostOf(uri);
    const titleHost = title.toLowerCase().trim().replace(/^www\./, "");
    const titleIsHost = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(titleHost);
    // Skip chunks clearly from another site (the title is that site's domain) before spending a redirect lookup.
    if (!onDomain(direct, domains) && (titleIsHost ? !onDomain(titleHost, domains) : !/vertexaisearch/.test(direct))) continue;
    const url = onDomain(direct, domains) ? uri : await resolve(uri);
    if (url && onDomain(hostOf(url), domains)) out.push({ url, title });
  }
  return out;
}

// ---- adapter ----

export type GeminiAdapterOptions = { env?: Env; retry?: RetryOptions; resolveRedirect?: (uri: string) => Promise<string | null> };

export function createGeminiAdapter(client: GeminiClient, opts: GeminiAdapterOptions = {}) {
  const env = opts.env ?? process.env;
  type Meta = { task: string; model: string; kind: AiUsageKind; imageSize?: string | null; retries?: number };
  /** One provider call (with the shared retry policy), reported to the usage meter once it settles. */
  const call = async (meta: Meta, fn: () => Promise<GenerateContentResponse>) => {
    const retry = meta.retries == null ? opts.retry : { ...opts.retry, retries: meta.retries };
    try {
      const res = await withRetry(async () => {
        try {
          return await fn();
        } catch (e) {
          throw mapGeminiError(e);
        }
      }, retry);
      emitAiUsage({
        provider: P,
        task: meta.task,
        model: meta.model,
        kind: meta.kind,
        imageSize: meta.imageSize ?? null,
        ok: true,
        tokens: geminiTokens(res?.usageMetadata, meta.kind),
        images: meta.kind === "image" ? 1 : undefined,
        searches: meta.kind === "search" ? (res?.candidates?.[0]?.groundingMetadata?.webSearchQueries?.length ?? 0) : undefined,
      });
      return res;
    } catch (e) {
      emitAiUsage({ provider: P, task: meta.task, model: meta.model, kind: meta.kind, imageSize: meta.imageSize ?? null, ok: false, tokens: null });
      throw e;
    }
  };

  async function generateObject<T>(o: GenerateObjectOptions<T>): Promise<T> {
    const model = o.model ?? geminiModel(o.task, env);
    const res = await call({ task: o.task, model, kind: "text", retries: o.retries }, () =>
      client.models.generateContent({
        model,
        contents: [{ role: "user", parts: toGeminiParts(o.parts) }],
        config: {
          systemInstruction: o.system,
          responseMimeType: "application/json",
          responseJsonSchema: toGeminiSchema(o.schema),
          // Thinking tokens count against the output budget on Gemini, so leave headroom.
          maxOutputTokens: Math.max(o.maxTokens ?? 8192, 8192),
          thinkingConfig: thinkingFor(model, TASK_EFFORT[o.task]),
          httpOptions: { timeout: TASK_TIMEOUT_MS[o.task] },
        },
      }),
    );
    return parseGeminiObject(res, o.schema);
  }

  async function generateText(o: GenerateTextOptions): Promise<string> {
    const model = o.model ?? geminiModel(o.task, env);
    const res = await call({ task: o.task, model, kind: "text", retries: o.retries }, () =>
      client.models.generateContent({
        model,
        contents: [{ role: "user", parts: toGeminiParts(o.parts) }],
        config: {
          systemInstruction: o.system,
          maxOutputTokens: Math.max(o.maxTokens ?? 4000, 4000),
          thinkingConfig: thinkingFor(model, TASK_EFFORT[o.task]),
          httpOptions: { timeout: TASK_TIMEOUT_MS[o.task] },
        },
      }),
    );
    checkGeminiResponse(res);
    const text = responseText(res);
    if (!text) throw new AiResponseError("Gemini returned an empty answer.", P, "empty");
    return text;
  }

  async function generateTryOn(o: TryOnOptions): Promise<TryOnResult> {
    if (!o.garments.length) throw new AiResponseError("Pick at least one garment to try on.", P, "invalid");
    const model = geminiImageModel(env);
    const imageSize = o.imageSize ?? "1K";
    const res = await call({ task: "tryon", model, kind: "image", imageSize }, () =>
      client.models.generateContent({
        model,
        contents: [
          {
            role: "user",
            parts: [
              { text: tryOnPrompt(o.garments) },
              ...toGeminiParts([o.person, ...o.garments.map((g) => g.image)]),
            ],
          },
        ],
        config: {
          responseModalities: ["IMAGE", "TEXT"],
          imageConfig: { imageSize },
          httpOptions: { timeout: TRYON_TIMEOUT_MS },
        },
      }),
    );
    return imageFrom(res);
  }

  /** The photo-real portrait avatar: one angle of the person, from identity references (see src/lib/portrait). */
  async function generatePortrait(o: PortraitOptions): Promise<TryOnResult> {
    if (!o.parts.some((p) => p.type === "image")) throw new AiResponseError("A portrait needs at least one photo of you.", P, "invalid");
    const model = o.model ?? geminiPortraitModel(env);
    const imageSize = o.imageSize ?? "1K";
    const res = await call({ task: o.task ?? "portrait", model, kind: "image", imageSize }, () =>
      client.models.generateContent({
        model,
        contents: [{ role: "user", parts: toGeminiParts(o.parts) }],
        config: {
          responseModalities: ["IMAGE", "TEXT"],
          imageConfig: { imageSize, aspectRatio: o.aspectRatio ?? "3:4" },
          httpOptions: { timeout: PORTRAIT_TIMEOUT_MS },
        },
      }),
    );
    return imageFrom(res);
  }

  /**
   * Google Search grounding. The Gemini API's googleSearch tool can't restrict domains, so the prompt asks for
   * `site:` searches and every URL is filtered to `domains` afterwards (here and again by the caller).
   */
  async function searchWeb<T>(o: WebSearchOptions<T>): Promise<WebSearchResult<T>> {
    const model = geminiModel(o.task, env);
    const sitePrompt = `${o.prompt}\n\nUse Google Search before answering; never answer from memory, and only return URLs your searches found. Only use pages on ${o.domains.join(", ")}. Put "site:${o.domains[0]}" in every search. Run at most ${o.maxSearches} searches.`;
    const res = await call({ task: o.task, model, kind: "search" }, () =>
      client.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ text: sitePrompt }] }],
        config: {
          systemInstruction: o.system,
          tools: [{ googleSearch: {} }],
          maxOutputTokens: Math.max(o.maxTokens ?? 8000, 8000),
          thinkingConfig: thinkingFor(model, TASK_EFFORT[o.task]),
          httpOptions: { timeout: TASK_TIMEOUT_MS[o.task] },
        },
      }),
    );
    checkGeminiResponse(res, true);
    const text = responseText(res);
    const sources = await groundingSources(res, o.domains, opts.resolveRedirect);
    const searches = res.candidates?.[0]?.groundingMetadata?.webSearchQueries?.length ?? 0;
    return { data: text ? parseJsonAnswer(text, o.schema) : null, sources, provider: "gemini", searches };
  }

  return { generateObject, generateText, generateTryOn, generatePortrait, searchWeb };
}
