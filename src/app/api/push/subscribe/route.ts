import { z } from "zod";
import { body, json, route } from "@/lib/stylist/http";
import { deletePushSubscription, savePushSubscription } from "@/lib/notify";

const SubSchema = z.object({
  endpoint: z.url().max(1000).refine((u) => u.startsWith("https://"), "endpoint must be https"),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

/** POST /api/push/subscribe <PushSubscription JSON> → store it for this user. */
export const POST = route(async (req, user) => {
  const sub = await body(req, SubSchema);
  savePushSubscription(user.id, sub, req.headers.get("user-agent"));
  return json({ ok: true }, 201);
});

/** DELETE /api/push/subscribe { endpoint? } → remove this device (or all devices when omitted). */
export const DELETE = route(async (req, user) => {
  const { endpoint } = await body(req, z.object({ endpoint: z.string().max(1000).optional() }));
  return json({ ok: true, removed: deletePushSubscription(user.id, endpoint) });
});
