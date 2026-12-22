/** Browser client for /api/portrait. */
import { ANGLES, type Angle } from "@/lib/portrait/angles";

export type PortraitUsage = { used: number; limit: number; remaining: number };
export type Frames = Record<Angle, string | null>;
export type PortraitPlanDTO = { prefetch: boolean; sharpenOnZoom: boolean; mirrorRight: boolean; size: "1K" | "2K" | "4K" };
export type PortraitStatusDTO = {
  angles: Frames;
  /** The 2K re-make per angle, when one exists (Economy zoom). */
  sharp?: Frames;
  hasPhoto: boolean;
  provider: "gemini" | null;
  /** New renders allowed (Me > AI "Make new portraits", off by default). Existing renders are listed either way. */
  rendering?: boolean;
  photoUrl: string | null;
  usage: PortraitUsage;
  quality?: "economy" | "best";
  plan?: PortraitPlanDTO;
};
export type PortraitRenderDTO = {
  imagePath: string;
  imageUrl: string;
  angle: Angle;
  cached: boolean;
  /** This is the 2K re-make. */
  sharp?: boolean;
  /** Frames made for free alongside (the mirrored right twin of a left render). */
  extra?: Partial<Record<Angle, string | null>>;
  usage: PortraitUsage;
};
export type PortraitErrorCode = "no-photo" | "no-provider" | "no-items" | "cap" | "busy" | "failed" | "off" | "unknown";

export class PortraitClientError extends Error {
  constructor(
    message: string,
    readonly code: PortraitErrorCode,
  ) {
    super(message);
  }
}

async function parse<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: PortraitErrorCode };
  if (!res.ok) throw new PortraitClientError(data.error || "The portrait couldn't be rendered. Try again.", data.code ?? "unknown");
  return data;
}

export const emptyFrames = (): Frames => Object.fromEntries(ANGLES.map((a) => [a, null])) as Frames;

export async function fetchPortraitStatus(itemIds: string[] | null, signal?: AbortSignal): Promise<PortraitStatusDTO> {
  const q = itemIds?.length ? encodeURIComponent(itemIds.join(",")) : "base";
  return parse<PortraitStatusDTO>(await fetch(`/api/portrait?items=${q}`, { cache: "no-store", signal }));
}

export async function requestPortrait(
  itemIds: string[] | null,
  angle: Angle,
  regenerate = false,
  signal?: AbortSignal,
  size?: "2K",
): Promise<PortraitRenderDTO> {
  const res = await fetch("/api/portrait", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ itemIds: itemIds?.length ? itemIds : null, angle, regenerate, ...(size ? { size } : {}) }),
    signal,
  });
  return parse<PortraitRenderDTO>(res);
}

export type BodyPhotoSet = { front?: string; side?: string; back?: string };
export type AvatarPhotosDTO = { bodyPhotos: BodyPhotoSet; previous: BodyPhotoSet | null };

/** The current body photos and, while an avatar edit is undecided, the set from before it. */
export async function fetchAvatarPhotos(signal?: AbortSignal): Promise<AvatarPhotosDTO> {
  return parse<AvatarPhotosDTO>(await fetch("/api/profile/photos", { cache: "no-store", signal }));
}

/** "Edit your avatar": begin (keep the current photos aside), commit (Keep new) or revert (Go back to previous). */
export async function avatarEdit<P = unknown>(action: "begin" | "commit" | "revert"): Promise<{ profile: P; previous: BodyPhotoSet | null }> {
  const res = await fetch("/api/profile/photos", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
  return parse(res);
}

/** Fetch and decode images ahead of time (the service worker keeps them), so turning never waits. Best effort. */
export function preloadFrames(urls: readonly (string | null | undefined)[]): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  return Promise.all(
    urls.filter((u): u is string => Boolean(u)).map((u) => {
      const img = new Image();
      img.decoding = "async";
      img.src = u;
      return img.decode().catch(() => undefined);
    }),
  ).then(() => undefined);
}

export type BestPhotoKind = "front" | "left" | "right" | "back";
export type BestPhotosDTO = { photos: Record<BestPhotoKind, string | null>; ratio: string };
export type BestShapeStatusDTO = BestPhotosDTO & {
  hasPhoto: boolean;
  provider: "gemini" | null;
  rendering: boolean;
  usage: PortraitUsage;
  /** The best-shape edit made from exactly these photos, when one exists. */
  bestUrl: string | null;
};
export type BestShapeRenderDTO = { frontUrl: string; bestUrl: string; ratio: string; cached: boolean; usage: PortraitUsage };

/** "Your best shape": your photos and what exists (never calls the image model). */
export async function fetchBestShapeStatus(signal?: AbortSignal): Promise<BestShapeStatusDTO> {
  return parse<BestShapeStatusDTO>(await fetch("/api/portrait?mode=best-shape", { cache: "no-store", signal }));
}

/** Make (or fetch the cached) best-shape edit of your front photo. One image call unless cached. */
export async function requestBestShape(regenerate = false, signal?: AbortSignal): Promise<BestShapeRenderDTO> {
  const res = await fetch("/api/portrait", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "best-shape", regenerate }),
    signal,
  });
  return parse<BestShapeRenderDTO>(res);
}

/** Add or replace one of your best-shape photos (HEIC is converted on the server). */
export async function uploadBestPhoto(kind: BestPhotoKind, file: File): Promise<BestPhotosDTO> {
  const fd = new FormData();
  fd.set("kind", kind);
  fd.set("file", file);
  return parse<BestPhotosDTO>(await fetch("/api/portrait/best-shape-photos", { method: "POST", body: fd }));
}

export async function deleteBestPhoto(kind: BestPhotoKind): Promise<BestPhotosDTO> {
  return parse<BestPhotosDTO>(await fetch(`/api/portrait/best-shape-photos?kind=${kind}`, { method: "DELETE" }));
}

export type HairStatusDTO = {
  hasSource: boolean;
  provider: "gemini" | null;
  rendering: boolean;
  usage: PortraitUsage;
  /** Your head-and-hair crop, when you have chosen a photo. */
  sourceUrl: string | null;
  /** The render for each hairstyle already made from this crop. */
  results: Record<string, string | null>;
  /** The photo to cut the crop from (a face photo first), when you have no crop yet. */
  candidate: { from: "own" | "face" | "front" | "best"; url: string | null } | null;
  frame: "masculine" | "feminine" | "neutral";
  hairStyle: string | null;
};
export type HairRenderDTO = { sourceUrl: string; imageUrl: string; styleId: string; cached: boolean; usage: PortraitUsage };

export async function fetchHairStatus(signal?: AbortSignal): Promise<HairStatusDTO> {
  return parse<HairStatusDTO>(await fetch("/api/portrait?mode=hair", { cache: "no-store", signal }));
}

/** Try one hairstyle on your crop. One image call unless cached. */
export async function requestHair(styleId: string, regenerate = false, signal?: AbortSignal): Promise<HairRenderDTO> {
  const res = await fetch("/api/portrait", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "hair", styleId, regenerate }),
    signal,
  });
  return parse<HairRenderDTO>(res);
}

/** Cut your head-and-hair crop from the chosen photo (the box is fractions of the photo). */
export async function setHairSource(from: "own" | "face" | "front" | "best", box: { x: number; y: number; w: number; h: number }): Promise<{ sourceUrl: string | null; changed: boolean }> {
  const res = await fetch("/api/portrait/hair-source", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from, box }) });
  return parse(res);
}

/** Delete your hair crop and the hairstyle pictures made from it. */
export async function clearHairSource(): Promise<void> {
  await parse(await fetch("/api/portrait/hair-source", { method: "DELETE" }));
}

/** Add the photo you want to try hairstyles on. It is kept separate from your avatar's photos. */
export async function uploadHairPhoto(file: File): Promise<{ photoUrl: string | null }> {
  const fd = new FormData();
  fd.set("file", file);
  return parse(await fetch("/api/portrait/hair-source", { method: "POST", body: fd }));
}
