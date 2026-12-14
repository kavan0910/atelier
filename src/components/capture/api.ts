/** Browser client for /api/profile/captures. */
import type { CaptureKind } from "@/lib/portrait/captures";
import type { Tracker } from "./sectors";

export type CaptureFrameDTO = { id: string; kind: CaptureKind; target: number; yaw: number; pitch: number | null; manual: boolean; url: string };
export type CaptureSetDTO = { savedAt: number; frames: CaptureFrameDTO[] };
export type CapturesDTO = { current: CaptureSetDTO | null; previous: CaptureSetDTO | null };

async function parse<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "That didn't work. Try again.");
  return data;
}

export async function fetchCaptures(signal?: AbortSignal): Promise<CapturesDTO> {
  return parse(await fetch("/api/profile/captures", { cache: "no-store", signal }));
}

/** The multipart body for the chosen frames: one file per filled sector, plus the measured angles. Pure. */
export function captureForm(trackers: readonly Tracker[], frames: ReadonlyMap<string, Blob>): { form: FormData; count: number } {
  const form = new FormData();
  const meta: { kind: CaptureKind; target: number; yaw: number; pitch: number | null; manual: boolean; field: string }[] = [];
  for (const t of trackers) {
    for (const s of t.sectors) {
      const blob = s.best && frames.get(s.best.frameId);
      if (!s.filled || !s.best || !blob) continue;
      const field = `f${meta.length}`;
      meta.push({ kind: t.kind, target: s.target, yaw: s.best.yaw, pitch: s.best.pitch, manual: s.best.manual, field });
      form.append(field, blob, `${field}.jpg`);
    }
  }
  form.append("meta", JSON.stringify(meta));
  return { form, count: meta.length };
}

export async function saveCaptures(form: FormData): Promise<CapturesDTO> {
  return parse(await fetch("/api/profile/captures", { method: "POST", body: form }));
}

export async function decideCaptures(action: "commit" | "revert"): Promise<CapturesDTO> {
  return parse(await fetch("/api/profile/captures", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) }));
}

export async function deleteCaptures(): Promise<CapturesDTO> {
  return parse(await fetch("/api/profile/captures", { method: "DELETE" }));
}
