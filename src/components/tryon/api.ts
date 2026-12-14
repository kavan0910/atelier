/** Browser client for /api/tryon. */
export type TryOnUsage = { used: number; limit: number; remaining: number };
/** `rendering`: new try-ons allowed (Me > AI "Make new portraits and try-ons", off by default). */
export type TryOnStatusDTO = { usage: TryOnUsage; provider: "gemini" | "fashn" | null; rendering?: boolean; hasPhoto: boolean; personUrl: string | null };
export type TryOnRenderDTO = { imageUrl: string; personUrl: string | null; provider: string; cached: boolean; itemIds: string[]; usage: TryOnUsage };
export type TryOnErrorCode = "no-items" | "no-photo" | "no-provider" | "cap" | "busy" | "failed" | "off" | "unknown";

export class TryOnClientError extends Error {
  constructor(
    message: string,
    readonly code: TryOnErrorCode,
  ) {
    super(message);
  }
}

async function parse<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: TryOnErrorCode };
  if (!res.ok) throw new TryOnClientError(data.error || "Try-on failed. Try again.", data.code ?? "unknown");
  return data;
}

export async function fetchTryOnStatus(): Promise<TryOnStatusDTO> {
  return parse<TryOnStatusDTO>(await fetch("/api/tryon", { cache: "no-store" }));
}

export async function requestTryOn(itemIds: string[], regenerate = false, signal?: AbortSignal): Promise<TryOnRenderDTO> {
  const res = await fetch("/api/tryon", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ itemIds, regenerate }),
    signal,
  });
  return parse<TryOnRenderDTO>(res);
}
