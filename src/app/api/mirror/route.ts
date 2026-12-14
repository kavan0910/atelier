import { connection } from "next/server";
import { z } from "zod";
import { sameOrigin } from "@/lib/auth/request";
import { HttpError, fileField, handler, jsonError, readForm } from "@/lib/wardrobe/http";
import { WeatherSchema } from "@/lib/stylist/http";
import { imageUrl } from "@/lib/wardrobe/constants";
import { appMirrorDeps } from "@/lib/mirror/server";
import { MirrorError, runMirrorCheck } from "@/lib/mirror/service";

const IdList = z.array(z.string().min(1).max(80)).max(20);

function parseJsonField<S extends z.ZodType>(form: FormData, name: string, schema: S): z.infer<S> | undefined {
  const raw = form.get(name);
  if (typeof raw !== "string" || !raw) return undefined;
  try {
    const r = schema.safeParse(JSON.parse(raw));
    if (r.success) return r.data;
  } catch {
    /* fall through */
  }
  throw new HttpError(400, `Invalid "${name}".`);
}

/**
 * POST /api/mirror (multipart): photo (file), itemIds (JSON array), occasion, weather (JSON), save ("1" to keep it).
 * → { critique, candidates: [{ id, name, category, imageUrl, colors }], savedUrl }
 * The selfie is processed in memory; it's written to disk only when save=1.
 */
export const POST = handler(async (req, user) => {
  await connection();
  if (!(await sameOrigin())) throw new HttpError(403, "Cross-origin request refused");
  const form = await readForm(req);
  const photo = await fileField(form, "photo", true);
  const itemIds = parseJsonField(form, "itemIds", IdList) ?? [];
  const weather = parseJsonField(form, "weather", WeatherSchema) ?? null;
  const occasion = typeof form.get("occasion") === "string" ? String(form.get("occasion")).slice(0, 80) : null;
  const save = form.get("save") === "1";
  try {
    const r = await runMirrorCheck(appMirrorDeps(), user.id, { photo, itemIds, occasion, weather, save });
    return Response.json(
      {
        critique: r.critique,
        candidates: r.candidates.map(({ imagePath, ...c }) => ({ ...c, imageUrl: imageUrl(imagePath) })),
        savedUrl: imageUrl(r.savedPath),
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    if (e instanceof MirrorError) return jsonError(e.status, e.message, { code: e.code });
    throw e;
  }
});
