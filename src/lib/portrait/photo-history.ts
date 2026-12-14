/**
 * "Edit your avatar": the previous body photo set is kept until the person decides between the new avatar and the
 * old one. While an edit is open, `previous.json` (next to the photos, in the user's own upload folder) records the
 * photo set from before the edit, and the files it names are never deleted. Keep new deletes the old files; Go back
 * restores the old set and deletes the new files. Portrait renders are keyed by a hash of the photo bytes, so the
 * old renders stay valid after going back and the new photos simply render on demand.
 *
 * Pure planning functions plus small file helpers that take the folder as an argument (unit-testable).
 */
import fs from "node:fs/promises";
import path from "node:path";

export const BODY_KINDS = ["front", "side", "back"] as const;
export type BodyKind = (typeof BODY_KINDS)[number];
export type BodyPhotos = Partial<Record<BodyKind, string>>;

/** The kept-aside photo set while an edit is undecided. */
export type PhotoEdit = { previous: BodyPhotos; startedAt: number };

const FILE = "previous.json";

const paths = (b: BodyPhotos | null | undefined) => new Set(BODY_KINDS.map((k) => b?.[k]).filter((p): p is string => Boolean(p)));

/** Only the three body kinds, only non-empty strings (the stored JSON is untrusted input). */
export function cleanBodyPhotos(v: unknown): BodyPhotos {
  const out: BodyPhotos = {};
  if (!v || typeof v !== "object") return out;
  for (const k of BODY_KINDS) {
    const p = (v as Record<string, unknown>)[k];
    if (typeof p === "string" && p) out[k] = p;
  }
  return out;
}

/** Starting an edit: the first snapshot wins, so a second round of changes can still go back to the original. */
export function beginPlan(existing: PhotoEdit | null, current: BodyPhotos, now: number): PhotoEdit {
  return existing ?? { previous: { ...current }, startedAt: now };
}

/** A body photo is being replaced or removed: may its old file be deleted now? Not if the open edit needs it. */
export function canDelete(file: string | undefined, edit: PhotoEdit | null): boolean {
  return Boolean(file) && !paths(edit?.previous).has(file!);
}

/** Keep new: the photos from before the edit that the new set doesn't use any more. */
export function commitPlan(edit: PhotoEdit, current: BodyPhotos): { remove: string[] } {
  const keep = paths(current);
  return { remove: [...paths(edit.previous)].filter((p) => !keep.has(p)) };
}

/** Go back: the old set becomes current again; the new photos it doesn't use are deleted. */
export function revertPlan(edit: PhotoEdit, current: BodyPhotos): { bodyPhotos: BodyPhotos; remove: string[] } {
  const keep = paths(edit.previous);
  return { bodyPhotos: { ...edit.previous }, remove: [...paths(current)].filter((p) => !keep.has(p)) };
}

/** Which kinds differ between two sets (what the edit changed). */
export function changedKinds(a: BodyPhotos, b: BodyPhotos): BodyKind[] {
  return BODY_KINDS.filter((k) => (a[k] ?? null) !== (b[k] ?? null));
}

// ── files (dir = the user's profile photo folder) ──

export async function readEdit(dir: string): Promise<PhotoEdit | null> {
  try {
    const raw = JSON.parse(await fs.readFile(path.join(dir, FILE), "utf8")) as Partial<PhotoEdit>;
    return { previous: cleanBodyPhotos(raw.previous), startedAt: typeof raw.startedAt === "number" ? raw.startedAt : 0 };
  } catch {
    return null;
  }
}

export async function writeEdit(dir: string, edit: PhotoEdit): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `${FILE}.${process.pid}.tmp`);
  await fs.writeFile(tmp, JSON.stringify(edit));
  await fs.rename(tmp, path.join(dir, FILE));
}

export async function clearEdit(dir: string): Promise<void> {
  await fs.rm(path.join(dir, FILE), { force: true });
}
