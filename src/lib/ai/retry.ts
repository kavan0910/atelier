import { AiRequestError } from "./types";

export type RetryOptions = {
  /** Extra attempts after the first (default 1). */
  retries?: number;
  /** Base delay before a retry; rate limits wait twice as long. */
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Run `fn`; on a retryable AiRequestError (429 / 5xx / network) wait and try once more. */
export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const { retries = 1, baseDelayMs = 1000, sleep = defaultSleep } = opts;
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof AiRequestError) || !e.retryable || attempt >= retries) throw e;
      const factor = e.kind === "rate_limit" ? 2 : 1;
      const jitter = 0.75 + Math.random() * 0.5;
      await sleep(Math.round(baseDelayMs * factor * 2 ** attempt * jitter));
    }
  }
}
