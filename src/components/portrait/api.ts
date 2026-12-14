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
