import { NextResponse } from "next/server";
import sharp from "sharp";
import { requireUser } from "@/lib/server/session";
import { DATA_DIR } from "@/lib/server/paths";
import { jsonError } from "@/lib/auth/http";
import { sameOrigin } from "@/lib/auth/request";
import { capturesDir } from "@/lib/portrait/server";
import { clearAll, decide, readIndex, saveSet, type CaptureIndex, type CaptureSet, type NewFrame } from "@/lib/portrait/capture-store";
import { BODY_TARGETS, FACE_TARGETS, isTarget, wrap360, type CaptureKind } from "@/lib/portrait/captures";

/**
 * Guided capture frames (real photos of you from measured angles, used by the portrait). Only the frames the
 * person chose on the review screen are uploaded; nothing is sent while capturing.
 */
const MAX_FRAMES = FACE_TARGETS.length + BODY_TARGETS.length;
const MAX_BYTES = 8 * 1024 * 1024;

const fileUrl = (rel: string) => `/api/files/${rel.split("/").map(encodeURIComponent).join("/")}`;

function dtoSet(s: CaptureSet | null) {
  if (!s) return null;
  return {
    savedAt: s.savedAt,
    frames: s.frames.map((f) => ({ id: f.id, kind: f.kind, target: f.target, yaw: Math.round(f.yaw), pitch: f.pitch === null ? null : Math.round(f.pitch), manual: f.manual, url: fileUrl(f.path) })),
  };
}
const dto = (idx: CaptureIndex) => ({ current: dtoSet(idx.current), previous: dtoSet(idx.previous) });

export async function GET() {
  const user = await requireUser();
  return NextResponse.json(dto(await readIndex(capturesDir(user.id))));
}

type Meta = { kind: CaptureKind; target: number; yaw: number; pitch: number | null; manual: boolean; field: string };

function parseMeta(raw: unknown): Meta[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_FRAMES) return null;
  const out: Meta[] = [];
  const seen = new Set<string>();
  for (const m of raw) {
    if (!m || typeof m !== "object") return null;
    const r = m as Record<string, unknown>;
    const kind = r.kind === "face" || r.kind === "body" ? r.kind : null;
    if (!kind || typeof r.target !== "number" || !isTarget(kind, r.target)) return null;
    if (typeof r.field !== "string" || !/^[a-z0-9_-]{1,32}$/.test(r.field)) return null;
    const id = `${kind}:${r.target}`;
    if (seen.has(id)) return null;
    seen.add(id);
    const yaw = typeof r.yaw === "number" && Number.isFinite(r.yaw) ? r.yaw : r.target;
    const pitch = typeof r.pitch === "number" && Number.isFinite(r.pitch) ? Math.max(-90, Math.min(90, r.pitch)) : null;
    out.push({ kind, target: r.target, yaw: kind === "body" ? wrap360(yaw) : Math.max(-120, Math.min(120, yaw)), pitch, manual: r.manual === true, field: r.field });
  }
  return out;
}

/** Save the chosen frames as the new capture set: multipart `meta` (JSON list) plus one file per entry. */
export async function POST(req: Request) {
  if (!(await sameOrigin())) return jsonError(403, "Cross-origin request refused");
  const user = await requireUser();
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonError(400, "Expected multipart form data");
  }
  let meta: Meta[] | null = null;
  try {
    meta = parseMeta(JSON.parse(String(form.get("meta") ?? "")));
  } catch {
    meta = null;
  }
  if (!meta) return jsonError(400, "The capture details were not readable.");

  const frames: NewFrame[] = [];
  for (const m of meta) {
    const file = form.get(m.field);
    if (!(file instanceof File) || file.size === 0) return jsonError(400, "A captured frame is missing.");
    if (file.size > MAX_BYTES) return jsonError(413, "A captured frame is too large.");
    try {
      // Re-encode: drops all metadata, caps the size, and refuses anything that isn't an image.
      const jpeg = await sharp(Buffer.from(await file.arrayBuffer()), { failOn: "error" })
        .rotate()
        .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 88, mozjpeg: true })
        .toBuffer();
      frames.push({ kind: m.kind, target: m.target, yaw: m.yaw, pitch: m.pitch, manual: m.manual, jpeg });
    } catch {
      return jsonError(415, "A captured frame isn't an image we can read.");
    }
  }
  const idx = await saveSet(capturesDir(user.id), DATA_DIR, frames);
  return NextResponse.json(dto(idx));
}

/** PATCH { action: "commit" | "revert" }: Keep new captures, or Go back to the previous set. */
export async function PATCH(req: Request) {
  if (!(await sameOrigin())) return jsonError(403, "Cross-origin request refused");
  const user = await requireUser();
  const body = (await req.json().catch(() => ({}))) as { action?: unknown };
  if (body.action !== "commit" && body.action !== "revert") return jsonError(400, "Unknown action");
  return NextResponse.json(dto(await decide(capturesDir(user.id), body.action)));
}

/** Delete every capture frame. The portrait goes back to rendering from your photos alone. */
export async function DELETE() {
  if (!(await sameOrigin())) return jsonError(403, "Cross-origin request refused");
  const user = await requireUser();
  return NextResponse.json(dto(await clearAll(capturesDir(user.id))));
}
