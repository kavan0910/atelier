/** Browser client for /api/mirror. Types mirror src/lib/mirror/schema.ts. */
import type { Critique } from "@/lib/mirror/schema";

export type { Critique };
export type MirrorCandidate = { id: string; name: string; category: string; categoryGroup: string; imageUrl: string | null; colors: { name: string; hex: string }[] };
export type MirrorResponse = { critique: Critique; candidates: MirrorCandidate[]; savedUrl: string | null };
export type MirrorWeather = { tempC: number; feelsLikeC: number; minC: number; maxC: number; precipitationProb: number; code: number; isDay: boolean; windKph: number };

export class MirrorClientError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

export async function requestMirrorCheck(input: { photo: Blob; itemIds?: string[]; occasion?: string; weather?: MirrorWeather | null; save?: boolean }, signal?: AbortSignal): Promise<MirrorResponse> {
  const form = new FormData();
  form.set("photo", input.photo, "selfie.jpg");
  if (input.itemIds?.length) form.set("itemIds", JSON.stringify(input.itemIds));
  if (input.occasion) form.set("occasion", input.occasion);
  if (input.weather) form.set("weather", JSON.stringify(input.weather));
  if (input.save) form.set("save", "1");
  const res = await fetch("/api/mirror", { method: "POST", body: form, signal });
  const data = (await res.json().catch(() => ({}))) as MirrorResponse & { error?: string; code?: string };
  if (!res.ok) throw new MirrorClientError(data.error || "The mirror check failed. Try again.", data.code ?? "unknown");
  return data;
}
