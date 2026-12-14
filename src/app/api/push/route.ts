import { connection } from "next/server";
import { json, route } from "@/lib/stylist/http";
import { getProfile } from "@/lib/auth/profile";
import { pushConfigured, pushSubscriptionCount, vapidPublicKey } from "@/lib/notify";

/** GET /api/push → { configured, publicKey, subscriptions, morningPush } */
export const GET = route(async (_req, user) => {
  await connection();
  return json({
    configured: pushConfigured(),
    publicKey: pushConfigured() ? vapidPublicKey() : null,
    subscriptions: pushSubscriptionCount(user.id),
    morningPush: getProfile(user.id).settings.morningPush ?? null,
  });
});
