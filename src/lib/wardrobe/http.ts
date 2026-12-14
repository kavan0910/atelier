import "server-only";
/** Small helpers shared by the wardrobe route handlers. */
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import { requireUser, type CurrentUser } from "@/lib/server/session";
import { InvalidImageError, MAX_UPLOAD_BYTES } from "./storage";
import { UnsafeUrlError } from "./url-safety";
import { FetchFailedError } from "./product";
import { readableImage } from "@/lib/server/heic";
import { withAiUser } from "@/lib/ai/usage";

export class HttpError extends Error {
  constructor(public status: number, message: string, public extra?: Record<string, unknown>) {
    super(message);
  }
}

export const jsonError = (status: number, error: string, extra?: Record<string, unknown>) =>
  Response.json({ error, ...extra }, { status, headers: { "cache-control": "no-store" } });

/** Wrap a handler: resolves the user, maps known errors to JSON responses, rethrows Next.js control-flow errors. */
export function handler<C>(fn: (req: Request, user: CurrentUser, ctx: C) => Promise<Response>) {
  return async (req: Request, ctx: C): Promise<Response> => {
    try {
      const user = await requireUser();
      // AI calls made while serving this request count towards this user's usage meter.
      return await withAiUser(user.id, () => fn(req, user, ctx));
    } catch (e) {
      unstable_rethrow(e);
      if (e instanceof HttpError) return jsonError(e.status, e.message, e.extra);
      if (e instanceof InvalidImageError) return jsonError(415, e.message);
      if (e instanceof UnsafeUrlError) return jsonError(400, e.message);
      if (e instanceof FetchFailedError) return jsonError(502, e.message);
      console.error("[wardrobe api]", e);
      return jsonError(500, "Something went wrong.");
    }
  };
}

export async function readJson<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new HttpError(400, "Expected a JSON body.");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new HttpError(422, "Some fields are invalid.", { issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
  }
  return parsed.data;
}

/** Read an uploaded File field from multipart form data as a Buffer (size-capped). */
export async function fileField(form: FormData, name: string, required: true): Promise<Buffer>;
export async function fileField(form: FormData, name: string, required?: false): Promise<Buffer | null>;
export async function fileField(form: FormData, name: string, required = false): Promise<Buffer | null> {
  const f = form.get(name);
  if (!(f instanceof Blob) || f.size === 0) {
    if (required) throw new HttpError(400, `Missing file "${name}".`);
    return null;
  }
  if (f.size > MAX_UPLOAD_BYTES) throw new HttpError(413, "Image is larger than 25 MB.");
  return readableImage(Buffer.from(await f.arrayBuffer())); // HEIC → JPEG; other formats pass through
}

export async function readForm(req: Request): Promise<FormData> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_UPLOAD_BYTES * 2 + 1024 * 1024) throw new HttpError(413, "Upload is too large.");
  try {
    return await req.formData();
  } catch {
    throw new HttpError(400, "Expected multipart form data.");
  }
}
