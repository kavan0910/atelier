/**
 * Where guided capture frames live: `<uploads>/<user>/profile/captures/<setId>/<kind>_<target>.jpg`, with
 * `index.json` naming the current set and, while a recapture is undecided, the previous one (the same Keep new /
 * Go back to previous behaviour as Edit your avatar). A new set carries over the frames it didn't retake from
 * the current set (copied, so deleting one set never breaks the other).
 *
 * Takes the folders as arguments so it is unit-testable; the API route passes the real ones.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { captureId, cleanFrames, isTarget, type CaptureFrame, type CaptureKind } from "./captures";

export type CaptureSet = { id: string; savedAt: number; frames: CaptureFrame[] };
export type CaptureIndex = { current: CaptureSet | null; previous: CaptureSet | null };

const INDEX = "index.json";
const SET_ID = /^[0-9a-z]{6,40}$/;

function cleanSet(v: unknown): CaptureSet | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  if (typeof r.id !== "string" || !SET_ID.test(r.id)) return null;
  return { id: r.id, savedAt: typeof r.savedAt === "number" ? r.savedAt : 0, frames: cleanFrames(r.frames) };
}

export async function readIndex(dir: string): Promise<CaptureIndex> {
  try {
    const raw = JSON.parse(await fs.readFile(path.join(dir, INDEX), "utf8")) as Record<string, unknown>;
    return { current: cleanSet(raw.current), previous: cleanSet(raw.previous) };
  } catch {
    return { current: null, previous: null };
  }
}

async function writeIndex(dir: string, idx: CaptureIndex): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `${INDEX}.${process.pid}.${randomBytes(3).toString("hex")}.tmp`);
  await fs.writeFile(tmp, JSON.stringify(idx));
  await fs.rename(tmp, path.join(dir, INDEX));
}

const rmSet = (dir: string, set: CaptureSet | null) => (set ? fs.rm(path.join(dir, set.id), { recursive: true, force: true }) : Promise.resolve());

export type NewFrame = { kind: CaptureKind; target: number; yaw: number; pitch: number | null; manual: boolean; jpeg: Buffer };

/**
 * Which ids the new set takes from the current one: everything it didn't retake. Pure.
 */
export function carryOver(current: CaptureSet | null, retaken: readonly string[]): CaptureFrame[] {
  if (!current) return [];
  const taken = new Set(retaken);
  return current.frames.filter((f) => !taken.has(f.id));
}

/**
 * Save a capture session as the new current set. The set from before the session is kept as `previous` until
 * decided; if one is already undecided, that older set stays the one to go back to (the first snapshot wins, as
 * in Edit your avatar) and the in-between set is deleted.
 */
export async function saveSet(dir: string, dataDir: string, frames: readonly NewFrame[], now = Date.now()): Promise<CaptureIndex> {
  const idx = await readIndex(dir);
  const id = `${now.toString(36)}${randomBytes(4).toString("hex")}`;
  const setDir = path.join(dir, id);
  await fs.mkdir(setDir, { recursive: true });
  const rel = (abs: string) => path.relative(dataDir, abs).split(path.sep).join("/");
  const out: CaptureFrame[] = [];
  for (const f of frames) {
    if (!isTarget(f.kind, f.target)) continue;
    const file = path.join(setDir, `${f.kind}_${f.target < 0 ? `m${-f.target}` : f.target}.jpg`);
    await fs.writeFile(file, f.jpeg);
    out.push({
      id: captureId(f.kind, f.target),
      kind: f.kind,
      target: f.target,
      yaw: f.yaw,
      pitch: f.pitch,
      path: rel(file),
      sha: createHash("sha256").update(f.jpeg).digest("hex"),
      manual: f.manual,
    });
  }
  for (const f of carryOver(idx.current, out.map((x) => x.id))) {
    const src = path.resolve(dataDir, f.path);
    const dest = path.join(setDir, path.basename(src));
    try {
      await fs.copyFile(src, dest);
      out.push({ ...f, path: rel(dest) });
    } catch {
      /* the old file is gone: drop that frame */
    }
  }
  const keepAside = idx.previous ?? idx.current;
  if (idx.previous && idx.current) await rmSet(dir, idx.current);
  const next: CaptureIndex = { current: { id, savedAt: now, frames: cleanFrames(out) }, previous: keepAside };
  await writeIndex(dir, next);
  return next;
}

/** Keep new: forget the previous set. Go back: the previous set is current again and the new one is deleted. */
export async function decide(dir: string, action: "commit" | "revert"): Promise<CaptureIndex> {
  const idx = await readIndex(dir);
  if (!idx.previous) return idx;
  if (action === "commit") {
    await rmSet(dir, idx.previous);
    const next = { current: idx.current, previous: null };
    await writeIndex(dir, next);
    return next;
  }
  await rmSet(dir, idx.current);
  const next = { current: idx.previous, previous: null };
  await writeIndex(dir, next);
  return next;
}

/** Delete every capture frame (privacy: "Delete captures"). */
export async function clearAll(dir: string): Promise<CaptureIndex> {
  await fs.rm(dir, { recursive: true, force: true });
  return { current: null, previous: null };
}
