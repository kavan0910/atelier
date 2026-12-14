import "server-only";
/** Route-handler helpers for the stylist/weather APIs. */
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { requireUser, type CurrentUser } from "@/lib/server/session";
import { withAiUser } from "@/lib/ai/usage";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "cache-control": "no-store" } });

export function route<C = unknown>(fn: (req: Request, user: CurrentUser, ctx: C) => Promise<Response>) {
  return async (req: Request, ctx: C): Promise<Response> => {
    try {
      const user = await requireUser();
      // AI calls made while serving this request count towards this user's usage meter.
      return await withAiUser(user.id, () => fn(req, user, ctx));
    } catch (e) {
      unstable_rethrow(e);
      if (e instanceof ApiError) return json({ error: e.message }, e.status);
      console.error("[stylist api]", e);
      return json({ error: "Something went wrong." }, 500);
    }
  };
}

export async function body<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ApiError(400, "Expected a JSON body.");
  }
  const r = schema.safeParse(raw);
  if (!r.success) throw new ApiError(400, r.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
  return r.data;
}

export const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD");
export const PlaceSchema = z.object({ name: z.string().max(200), lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) });
export const WeatherSchema = z.object({
  tempC: z.number(),
  feelsLikeC: z.number(),
  minC: z.number(),
  maxC: z.number(),
  precipitationProb: z.number().min(0).max(100),
  code: z.number().int(),
  isDay: z.boolean(),
  windKph: z.number(),
});
