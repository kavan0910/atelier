import { connection } from "next/server";
import { z } from "zod";
import { body, json, route } from "@/lib/stylist/http";
import { listNotifications, markRead, unreadCount } from "@/lib/notify";

/** GET /api/notifications → { notifications (latest 30), unread } */
export const GET = route(async (_req, user) => {
  await connection();
  return json({ notifications: listNotifications(user.id), unread: unreadCount(user.id) });
});

/** POST /api/notifications { ids?: string[] } → mark read (all when ids omitted). */
export const POST = route(async (req, user) => {
  const { ids } = await body(req, z.object({ ids: z.array(z.string().max(80)).max(200).optional() }));
  const changed = markRead(user.id, ids);
  return json({ ok: true, changed, unread: unreadCount(user.id) });
});
