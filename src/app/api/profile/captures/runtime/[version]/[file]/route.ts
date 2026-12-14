import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { requireUser } from "@/lib/server/session";
import { DATA_DIR } from "@/lib/server/paths";
import { MEDIAPIPE_VERSION, MODELS, WASM_FILES, type ModelFile } from "@/components/capture/runtime";

/**
 * The guided capture's tracking runtime, served first-party so the browser never contacts a third party:
 * - the MediaPipe WASM straight from node_modules (installed with the app),
 * - the face and pose models, which the server downloads once into `<data>/cache/mediapipe/` and checks against
 *   pinned sha256 hashes. After that the capture works offline.
 * Not personal data, but only signed-in people may pull ~28 MB from this server.
 */
const WASM_DIR = path.join(process.cwd(), "node_modules", "@mediapipe", "tasks-vision", "wasm");
const MODEL_DIR = path.join(DATA_DIR, "cache", "mediapipe");
const pending = new Map<ModelFile, Promise<Buffer>>();

const isModel = (f: string): f is ModelFile => Object.hasOwn(MODELS, f);
const isWasm = (f: string): f is (typeof WASM_FILES)[number] => (WASM_FILES as readonly string[]).includes(f);

async function model(file: ModelFile): Promise<Buffer> {
  const spec = MODELS[file];
  const dest = path.join(MODEL_DIR, file);
  try {
    const have = await fs.readFile(dest);
    if (createHash("sha256").update(have).digest("hex") === spec.sha256) return have;
  } catch {
    /* not downloaded yet */
  }
  let p = pending.get(file);
  if (!p) {
    p = (async () => {
      const res = await fetch(spec.url, { signal: AbortSignal.timeout(120_000) });
      if (!res.ok) throw new Error(`model download failed: ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const sha = createHash("sha256").update(buf).digest("hex");
      if (sha !== spec.sha256) throw new Error(`model hash mismatch for ${file}`);
      await fs.mkdir(MODEL_DIR, { recursive: true });
      const tmp = `${dest}.${process.pid}.tmp`;
      await fs.writeFile(tmp, buf);
      await fs.rename(tmp, dest);
      return buf;
    })().finally(() => pending.delete(file));
    pending.set(file, p);
  }
  return p;
}

export async function GET(_req: Request, ctx: { params: Promise<{ version: string; file: string }> }) {
  await requireUser();
  const { version, file } = await ctx.params;
  if (version !== MEDIAPIPE_VERSION) return new Response("Not found", { status: 404 });
  const headers: Record<string, string> = {
    // The version is in the URL, so the bytes behind it never change.
    "cache-control": "private, max-age=31536000, immutable",
    "x-content-type-options": "nosniff",
    "cross-origin-resource-policy": "same-origin",
  };
  try {
    if (isWasm(file)) {
      const body = await fs.readFile(path.join(WASM_DIR, file));
      headers["content-type"] = file.endsWith(".wasm") ? "application/wasm" : "text/javascript; charset=utf-8";
      return new Response(new Uint8Array(body), { headers });
    }
    if (isModel(file)) {
      const body = await model(file);
      headers["content-type"] = "application/octet-stream";
      return new Response(new Uint8Array(body), { headers });
    }
  } catch (e) {
    console.warn("[capture runtime]", e instanceof Error ? e.message : e);
    return new Response("The tracking runtime isn't available right now.", { status: 503, headers: { "cache-control": "no-store" } });
  }
  return new Response("Not found", { status: 404 });
}
