import { stat } from "node:fs/promises";
import { requireUser } from "@/lib/server/session";
import { resolveData } from "@/lib/server/paths";
import { contentTypeFor, isUserPath, readStored } from "@/lib/wardrobe/storage";
import { isResizable, thumbnail, thumbWidth } from "@/lib/wardrobe/thumbs";

/**
 * Serves the signed-in user's own uploaded files only. Paths are relative to ATELIER_DATA_DIR.
 * `?w=<px>` on a photo serves a cached WebP resized to that width (see thumbs.ts), much smaller than the original.
 */
export async function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const user = await requireUser();
  const { path } = await ctx.params;
  const rel = path.join("/");
  if (path.some((p) => p === ".." || p === "." || p.includes("\0")) || !isUserPath(user.id, rel)) {
    return new Response("Not found", { status: 404 });
  }
  let info;
  try {
    info = await stat(resolveData(rel));
    if (!info.isFile()) throw new Error("not a file");
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const w = isResizable(rel) ? thumbWidth(new URL(req.url).searchParams.get("w")) : null;
  const etag = `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}${w ? `-w${w}` : ""}"`;
  const headers = {
    "content-type": w ? "image/webp" : contentTypeFor(rel),
    // File names are unique per write, so the content behind a URL never changes.
    "cache-control": "private, max-age=31536000, immutable",
    etag,
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
    "cross-origin-resource-policy": "same-origin",
  };
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  let body: Buffer;
  try {
    body = w ? await thumbnail(rel, w, info) : await readStored(rel);
  } catch {
    body = await readStored(rel); // resize failed (odd file): the original still works
    headers["content-type"] = contentTypeFor(rel);
  }
  return new Response(new Uint8Array(body), { headers: { ...headers, "content-length": String(body.byteLength) } });
}
