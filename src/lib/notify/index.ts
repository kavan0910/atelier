import "server-only";
/**
 * Notifications (Phase 3): in-app log + Web Push. STABLE contract: `notify(userId, n)`.
 * VAPID keys from env: VAPID_PUBLIC_KEY (or NEXT_PUBLIC_VAPID_PUBLIC_KEY), VAPID_PRIVATE_KEY,
 * optional VAPID_SUBJECT (mailto: or https: URL). Without keys, notifications are still logged in-app.
 * Generate keys: `npx web-push generate-vapid-keys`.
 */
import * as webpush from "web-push"; // v4 is ESM with named exports only (no default)
import { db } from "@/lib/db/client";
import {
  deleteSubscriptionWith,
  hasNotification,
  listNotificationsWith,
  markReadWith,
  notifyWith,
  saveSubscriptionWith,
  subscriptionCountWith,
  unreadCountWith,
  type NotificationDTO,
  type NotifyInput,
  type NotifyResult,
  type PushSender,
  type PushTarget,
} from "./core";

export type { NotifyInput, NotifyResult, NotificationDTO, PushTarget };

export function vapidPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || null;
}

export function pushConfigured(): boolean {
  return !!(vapidPublicKey() && process.env.VAPID_PRIVATE_KEY);
}

let configuredFor: string | null = null;
function sender(): PushSender | null {
  const pub = vapidPublicKey();
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return null;
  if (configuredFor !== pub) {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:atelier@example.invalid", pub, priv);
    configuredFor = pub;
  }
  return async (target, payload) => {
    await webpush.sendNotification(target, JSON.stringify(payload), { TTL: 6 * 60 * 60, urgency: "normal" });
  };
}

/** Record an in-app notification and send Web Push to all of the user's subscriptions. Deduped by dedupeKey. */
export async function notify(userId: string, n: NotifyInput): Promise<void> {
  await notifyDetailed(userId, n);
}

export async function notifyDetailed(userId: string, n: NotifyInput): Promise<NotifyResult> {
  let send: PushSender | null = null;
  try {
    send = sender();
  } catch (e) {
    console.warn("[notify] invalid VAPID configuration:", e instanceof Error ? e.message : e);
  }
  return notifyWith(db, send, userId, n);
}

export const alreadyNotified = (userId: string, dedupeKey: string) => hasNotification(db, userId, dedupeKey);
export const listNotifications = (userId: string, limit?: number) => listNotificationsWith(db, userId, limit);
export const unreadCount = (userId: string) => unreadCountWith(db, userId);
export const markRead = (userId: string, ids?: string[]) => markReadWith(db, userId, ids);
export const savePushSubscription = (userId: string, sub: PushTarget, ua?: string | null) => saveSubscriptionWith(db, userId, sub, ua);
export const deletePushSubscription = (userId: string, endpoint?: string) => deleteSubscriptionWith(db, userId, endpoint);
export const pushSubscriptionCount = (userId: string) => subscriptionCountWith(db, userId);
