"use client";
import type { Item } from "@/lib/wardrobe/filters";

export class ApiError extends Error {
  constructor(message: string, public status: number, public data: Record<string, unknown>) {
    super(message);
  }
}

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new ApiError(typeof data.error === "string" ? data.error : `Request failed (${res.status})`, res.status, data);
  return data as T;
}

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export type AiStatus = { ok: true } | { ok: false; reason: string; message: string };
/** Whether the AI photo clean-up ran on upload; on `ok: false` the client cuts the photo out on-device instead. */
export type CleanupStatus = { ok: true } | { ok: false; reason: "unavailable" | "cap" | "failed"; message: string };

export type MatchCandidate = {
  url: string;
  name: string;
  brand: string | null;
  images: string[];
  price: number | null;
  currency: string | null;
  inStock: boolean | null;
  score: number | null;
  reason: string | null;
};
export type MatchResult = { status: "ok" | "no_brand" | "no_store" | "no_results" | "blocked"; stores: string[]; candidates: MatchCandidate[]; searches: number; cached: boolean };

export const itemsApi = {
  patch: (id: string, patch: Partial<Item>) => api<{ item: Item }>(`/api/items/${id}`, json("PATCH", patch)).then((r) => r.item),
  remove: (id: string) => api<{ ok: true }>(`/api/items/${id}`, { method: "DELETE" }),
  create: (input: Partial<Item>) => api<{ item: Item }>(`/api/items`, json("POST", input)).then((r) => r.item),
  bulk: (body: { action: string; ids: string[]; date?: string; status?: string }) => api<{ items: Item[]; setId?: string }>(`/api/items/bulk`, json("POST", body)),
  uploadCutout: (id: string, cutout: Blob) => {
    const fd = new FormData();
    fd.append("cutout", cutout, "cutout.png");
    return api<{ item: Item }>(`/api/items/${id}/cutout`, { method: "POST", body: fd }).then((r) => r.item);
  },
  removeCutout: (id: string) => api<{ item: Item }>(`/api/items/${id}/cutout`, { method: "DELETE" }).then((r) => r.item),
  ingestPhoto: (original: Blob, cutout: Blob | null, opts: { clean?: boolean } = {}) => {
    const fd = new FormData();
    fd.append("original", original, "original.jpg");
    if (cutout) fd.append("cutout", cutout, "cutout.png");
    if (opts.clean) fd.append("clean", "1");
    return api<{ item: Item; ai: AiStatus; cleanup?: CleanupStatus }>(`/api/ingest/photo`, { method: "POST", body: fd });
  },
  /** AI clean-up of a piece's own photo, as its cutout. */
  cleanup: (id: string) => api<{ item: Item }>(`/api/items/${id}/cleanup`, { method: "POST" }).then((r) => r.item),
  /** Find the piece on its brand's own store. */
  findMatches: (id: string, fresh = false) => api<MatchResult>(`/api/items/${id}/matches`, json("POST", { fresh })),
  /** Use a found (or pasted) product: its photo becomes the piece's photo. */
  applyMatch: (id: string, url: string, image?: string | null) => api<{ item: Item }>(`/api/items/${id}/match`, json("POST", { url, image })).then((r) => r.item),
  ingestLink: (url: string) => api<{ item: Item; ai: AiStatus; meta: LinkMeta }>(`/api/ingest/link`, json("POST", { url })),
  ingestOutfit: (photo: Blob) => {
    const fd = new FormData();
    fd.append("photo", photo, "outfit.jpg");
    return api<{ items: Item[]; ai: AiStatus }>(`/api/ingest/outfit`, { method: "POST", body: fd });
  },
};

export type LinkMeta = { name: string | null; brand: string | null; image: string | null; price: number | null; currency: string | null; sourceUrl?: string };
