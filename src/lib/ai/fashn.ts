/**
 * FASHN virtual try-on (https://docs.fashn.ai): POST /v1/run → poll GET /v1/status/{id} → result.
 * Model `tryon-v1.6` (stable) takes one garment per run with category tops | bottoms | one-pieces, so
 * multiple garments are layered sequentially: each run's output becomes the next run's model image.
 * Garments outside those categories (shoes, accessories, drapes) are skipped.
 */
import { TRYON_TIMEOUT_MS, type Env } from "./config";
import { withRetry, type RetryOptions } from "./retry";
import { AiRequestError, AiResponseError, type TryOnOptions, type TryOnResult } from "./types";
import { emitAiUsage } from "./usage";

const P = "fashn";
const BASE_URL = "https://api.fashn.ai/v1";
const POLL_MS = 2000;

export type FashnCategory = "tops" | "bottoms" | "one-pieces";

const CATEGORY: Record<string, FashnCategory> = {
  top: "tops",
  ethnic_top: "tops",
  outerwear: "tops",
  activewear: "tops",
  bottom: "bottoms",
  ethnic_bottom: "bottoms",
  one_piece: "one-pieces",
  ethnic_set: "one-pieces",
};

export const fashnCategory = (categoryGroup: string): FashnCategory | null => CATEGORY[categoryGroup] ?? null;

type FetchFn = typeof fetch;
type StatusBody = { id?: string; status?: string; output?: string[]; error?: { name?: string; message?: string } | string | null };

export type FashnAdapterOptions = {
  apiKey: string;
  env?: Env;
  fetch?: FetchFn;
  sleep?: (ms: number) => Promise<void>;
  retry?: RetryOptions;
  now?: () => number;
};

const dataUri = (mediaType: string, b64: string) => `data:${mediaType};base64,${b64}`;

function httpError(status: number): AiRequestError {
  if (status === 401 || status === 403) return new AiRequestError("The FASHN API key was rejected.", P, "auth", status);
  if (status === 429) return new AiRequestError("FASHN is rate limited right now.", P, "rate_limit", status);
  if (status >= 500) return new AiRequestError(`FASHN server error (${status}).`, P, "server", status);
  return new AiRequestError(`FASHN rejected the request (${status}).`, P, "bad_request", status);
}

export function createFashnAdapter(opts: FashnAdapterOptions) {
  const doFetch = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  const model = opts.env?.FASHN_MODEL?.trim() || "tryon-v1.6";
  const headers = { Authorization: `Bearer ${opts.apiKey}`, "Content-Type": "application/json" };

  async function request<T>(url: string, init: RequestInit): Promise<T> {
    return withRetry(async () => {
      let res: Response;
      try {
        res = await doFetch(url, { ...init, headers, signal: AbortSignal.timeout(30_000) });
      } catch (e) {
        const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
        throw new AiRequestError(timeout ? "FASHN took too long to respond." : "Couldn't reach FASHN.", P, timeout ? "timeout" : "network");
      }
      if (!res.ok) throw httpError(res.status);
      return (await res.json()) as T;
    }, opts.retry);
  }

  async function runOne(modelImage: string, garmentImage: string, category: FashnCategory, deadline: number): Promise<string> {
    const run = await request<{ id?: string; error?: unknown }>(`${BASE_URL}/run`, {
      method: "POST",
      body: JSON.stringify({
        model_name: model,
        inputs: { model_image: modelImage, garment_image: garmentImage, category, mode: "quality", output_format: "png", return_base64: true },
      }),
    });
    if (!run.id) throw new AiResponseError("FASHN didn't start the try-on.", P, "invalid");
    while (now() < deadline) {
      await sleep(POLL_MS);
      const s = await request<StatusBody>(`${BASE_URL}/status/${encodeURIComponent(run.id)}`, { method: "GET" });
      if (s.status === "completed") {
        const out = s.output?.[0];
        if (!out) throw new AiResponseError("FASHN returned no image.", P, "empty");
        return out;
      }
      if (s.status === "failed") {
        const name = typeof s.error === "object" && s.error ? s.error.name : undefined;
        throw new AiResponseError(
          name === "PoseError" ? "FASHN couldn't read the pose in your photo. Try a front-facing, full-length photo." : `FASHN try-on failed${name ? ` (${name})` : ""}.`,
          P,
          name === "NSFWError" ? "refusal" : "invalid",
        );
      }
    }
    throw new AiRequestError("FASHN took too long to finish the try-on.", P, "timeout");
  }

  /** Output is a data URI (return_base64) or a CDN URL; turn either into bytes. */
  async function toBytes(output: string): Promise<{ data: Buffer; mediaType: string }> {
    const m = /^data:([^;]+);base64,([\s\S]*)$/.exec(output);
    if (m) return { mediaType: m[1], data: Buffer.from(m[2], "base64") };
    const res = await doFetch(output, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw httpError(res.status);
    return { mediaType: res.headers.get("content-type") ?? "image/png", data: Buffer.from(await res.arrayBuffer()) };
  }

  async function generateTryOn(o: TryOnOptions): Promise<TryOnResult> {
    const steps = o.garments.flatMap((g) => {
      const category = fashnCategory(g.categoryGroup);
      return category ? [{ category, image: dataUri(g.image.mediaType, g.image.data) }] : [];
    });
    if (!steps.length) throw new AiResponseError("FASHN can only try on tops, bottoms and one-pieces.", P, "invalid");
    const deadline = now() + TRYON_TIMEOUT_MS * steps.length;
    let current = dataUri(o.person.mediaType, o.person.data);
    let done = 0;
    try {
      for (const step of steps) {
        current = await runOne(current, step.image, step.category, deadline);
        done++;
      }
    } finally {
      // FASHN bills per run: every finished run counts, even when a later layer fails.
      emitAiUsage({ provider: P, task: "tryon", model: "fashn", kind: "image", imageSize: "1K", ok: done > 0, tokens: null, images: done });
    }
    return { ...(await toBytes(current)), provider: P };
  }

  return { generateTryOn };
}
