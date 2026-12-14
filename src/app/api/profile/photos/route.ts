import { NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { requireUser } from "@/lib/server/session";
import { getProfile, updateProfile } from "@/lib/auth/profile";
import { DATA_DIR, UPLOADS_DIR, resolveData } from "@/lib/server/paths";
import { jsonError } from "@/lib/auth/http";
import { sameOrigin } from "@/lib/auth/request";
import { readableImage } from "@/lib/server/heic";
import { beginPlan, canDelete, clearEdit, commitPlan, readEdit, revertPlan, writeEdit } from "@/lib/portrait/photo-history";

const KINDS = ["front", "side", "back", "face"] as const;
type Kind = (typeof KINDS)[number];
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_FACE_PHOTOS = 5;

const profileDir = (userId: string) => path.join(UPLOADS_DIR, userId, "profile");

async function removeFile(rel: string | undefined) {
  if (!rel) return;
  try {
    await fs.unlink(resolveData(rel));
  } catch {
    /* already gone */
  }
}

/**
 * Upload a body (front/side/back) or face photo. Re-encoded with sharp: auto-rotated, resized,
 * and ALL metadata (EXIF, GPS, XMP, ICC) stripped — sharp drops metadata unless asked to keep it.
 */
export async function POST(req: Request) {
  if (!(await sameOrigin())) return jsonError(403, "Cross-origin request refused");
  const user = await requireUser();
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonError(400, "Expected multipart form data");
  }
  const kind = form.get("kind") as Kind;
  const file = form.get("file");
  if (!KINDS.includes(kind)) return jsonError(400, "Unknown photo kind");
  if (!(file instanceof File) || file.size === 0) return jsonError(400, "No photo attached");
  if (file.size > MAX_BYTES) return jsonError(413, "Photo is too large (25 MB max)");

  let out: Buffer;
  try {
    out = await sharp(await readableImage(Buffer.from(await file.arrayBuffer())), { failOn: "error" })
      .rotate() // bake in EXIF orientation before metadata is dropped
      .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 86, mozjpeg: true })
      .toBuffer();
  } catch {
    return jsonError(415, "That file isn't an image we can read");
  }

  const dir = profileDir(user.id);
  await fs.mkdir(dir, { recursive: true });
  const name = `${kind}-${Date.now()}-${randomBytes(4).toString("hex")}.jpg`;
  await fs.writeFile(path.join(dir, name), out);
  const rel = path.relative(DATA_DIR, path.join(dir, name)).split(path.sep).join("/");

  const profile = getProfile(user.id);
  if (kind === "face") {
    const facePhotos = [...profile.facePhotos, rel];
    while (facePhotos.length > MAX_FACE_PHOTOS) await removeFile(facePhotos.shift());
    return NextResponse.json({ path: rel, profile: updateProfile(user.id, { facePhotos }) });
  }
  // An open "Edit your avatar" keeps the previous photos until the person keeps the new ones or goes back.
  const edit = await readEdit(dir);
  if (canDelete(profile.bodyPhotos[kind], edit)) await removeFile(profile.bodyPhotos[kind]);
  return NextResponse.json({ path: rel, profile: updateProfile(user.id, { bodyPhotos: { ...profile.bodyPhotos, [kind]: rel } }) });
}

/** DELETE ?kind=front|side|back  or  ?path=<face photo relative path> */
export async function DELETE(req: Request) {
  if (!(await sameOrigin())) return jsonError(403, "Cross-origin request refused");
  const user = await requireUser();
  const sp = new URL(req.url).searchParams;
  const profile = getProfile(user.id);
  const kind = sp.get("kind");
  if (kind === "front" || kind === "side" || kind === "back") {
    if (canDelete(profile.bodyPhotos[kind], await readEdit(profileDir(user.id)))) await removeFile(profile.bodyPhotos[kind]);
    const bodyPhotos = { ...profile.bodyPhotos };
    delete bodyPhotos[kind];
    return NextResponse.json({ profile: updateProfile(user.id, { bodyPhotos }) });
  }
  const p = sp.get("path");
  if (p && profile.facePhotos.includes(p)) {
    await removeFile(p);
    return NextResponse.json({ profile: updateProfile(user.id, { facePhotos: profile.facePhotos.filter((x) => x !== p) }) });
  }
  return jsonError(400, "Nothing to delete");
}

/** The body photos and the open avatar edit, if any (its previous photo set). */
export async function GET() {
  const user = await requireUser();
  const profile = getProfile(user.id);
  const edit = await readEdit(profileDir(user.id));
  return NextResponse.json({ bodyPhotos: profile.bodyPhotos ?? {}, previous: edit?.previous ?? null });
}

/**
 * "Edit your avatar". PATCH { action }:
 * - "begin": keep the current photo set aside (the first begin wins until the edit is decided).
 * - "commit" (Keep new): delete the old photos the new set doesn't use.
 * - "revert" (Go back to previous): restore the old set, delete the new photos.
 * Portrait renders are keyed by the photos' bytes, so the old renders are valid again after a revert.
 */
export async function PATCH(req: Request) {
  if (!(await sameOrigin())) return jsonError(403, "Cross-origin request refused");
  const user = await requireUser();
  const body = (await req.json().catch(() => ({}))) as { action?: unknown };
  const dir = profileDir(user.id);
  const profile = getProfile(user.id);
  const current = profile.bodyPhotos ?? {};
  const edit = await readEdit(dir);
  switch (body.action) {
    case "begin": {
      const next = beginPlan(edit, current, Date.now());
      if (next !== edit) await writeEdit(dir, next);
      return NextResponse.json({ profile, previous: next.previous });
    }
    case "commit": {
      if (!edit) return NextResponse.json({ profile, previous: null });
      await clearEdit(dir);
      for (const f of commitPlan(edit, current).remove) await removeFile(f);
      return NextResponse.json({ profile, previous: null });
    }
    case "revert": {
      if (!edit) return jsonError(409, "There is no previous photo set to go back to.");
      const plan = revertPlan(edit, current);
      const next = updateProfile(user.id, { bodyPhotos: plan.bodyPhotos });
      await clearEdit(dir);
      for (const f of plan.remove) await removeFile(f);
      return NextResponse.json({ profile: next, previous: null });
    }
    default:
      return jsonError(400, "Unknown action");
  }
}
