/**
 * Notification core with injected DB + push sender (so tests use in-memory SQLite and a fake sender).
 * `notify` = dedupe by (userId, dedupeKey) → insert in-app row → Web Push to every subscription;
 * subscriptions answering 404/410 (expired/unsubscribed) are deleted.
 */
import { and, desc, eq, inArray, isNull, count } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "../db/schema";

export type Db = BetterSQLite3Database<typeof schema>;

export type NotifyKind = "deal" | "morning" | "calendar" | "system";
export type NotifyInput = { kind: NotifyKind; title: string; body: string; url?: string; dedupeKey?: string };

export type PushTarget = { endpoint: string; keys: { p256dh: string; auth: string } };
export type PushPayload = { title: string; body: string; url: string; tag?: string; id: string };
/** Sends one push; throws an error with `statusCode` on failure (web-push's WebPushError shape). */
export type PushSender = (target: PushTarget, payload: PushPayload) => Promise<void>;

export type NotifyResult =
  | { status: "duplicate" }
  | { status: "sent"; id: string; pushed: number; failed: number; removed: number };

function newId(): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return `ntf_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Same-origin relative paths only — a notification can't send you off-site. */
export function safeUrl(url: string | undefined): string {
  if (!url || !url.startsWith("/") || url.startsWith("//")) return "/today";
  return url.slice(0, 500);
}

export function hasNotification(db: Db, userId: string, dedupeKey: string): boolean {
  return !!db
    .select({ id: schema.notifications.id })
    .from(schema.notifications)
    .where(and(eq(schema.notifications.userId, userId), eq(schema.notifications.dedupeKey, dedupeKey)))
    .get();
}

export async function notifyWith(db: Db, send: PushSender | null, userId: string, n: NotifyInput, now = Date.now()): Promise<NotifyResult> {
  const dedupeKey = n.dedupeKey?.slice(0, 200) || null;
  if (dedupeKey && hasNotification(db, userId, dedupeKey)) return { status: "duplicate" };
  const id = newId();
  const url = safeUrl(n.url);
  db.insert(schema.notifications)
    .values({ id, userId, kind: n.kind, title: n.title.slice(0, 120), body: n.body.slice(0, 400), url, dedupeKey, createdAt: now })
    .run();

  let pushed = 0;
  let failed = 0;
  let removed = 0;
  if (send) {
    const subs = db.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, userId)).all();
    const payload: PushPayload = { id, title: n.title.slice(0, 120), body: n.body.slice(0, 400), url, tag: dedupeKey ?? n.kind };
    const results = await Promise.allSettled(subs.map((s) => send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload)));
    const gone: string[] = [];
    results.forEach((r, i) => {
      if (r.status === "fulfilled") pushed++;
      else {
        failed++;
        const code = (r.reason as { statusCode?: number })?.statusCode;
        if (code === 404 || code === 410) gone.push(subs[i].endpoint);
      }
    });
    if (gone.length) {
      removed = db.delete(schema.pushSubscriptions).where(inArray(schema.pushSubscriptions.endpoint, gone)).run().changes;
    }
  }
  return { status: "sent", id, pushed, failed, removed };
}

export type NotificationDTO = { id: string; kind: NotifyKind; title: string; body: string; url: string | null; readAt: number | null; createdAt: number };

export function listNotificationsWith(db: Db, userId: string, limit = 30): NotificationDTO[] {
  return db
    .select({
      id: schema.notifications.id,
      kind: schema.notifications.kind,
      title: schema.notifications.title,
      body: schema.notifications.body,
      url: schema.notifications.url,
      readAt: schema.notifications.readAt,
      createdAt: schema.notifications.createdAt,
    })
    .from(schema.notifications)
    .where(eq(schema.notifications.userId, userId))
    .orderBy(desc(schema.notifications.createdAt))
    .limit(limit)
    .all();
}

export function unreadCountWith(db: Db, userId: string): number {
  return (
    db
      .select({ n: count() })
      .from(schema.notifications)
      .where(and(eq(schema.notifications.userId, userId), isNull(schema.notifications.readAt)))
      .get()?.n ?? 0
  );
}

/** Mark the given notifications (or all, when ids is omitted) read. */
export function markReadWith(db: Db, userId: string, ids?: string[], now = Date.now()): number {
  const base = and(eq(schema.notifications.userId, userId), isNull(schema.notifications.readAt));
  const where = ids ? and(base, inArray(schema.notifications.id, ids.length ? ids : ["-"])) : base;
  return db.update(schema.notifications).set({ readAt: now }).where(where).run().changes;
}

export function saveSubscriptionWith(db: Db, userId: string, sub: PushTarget, userAgent?: string | null): void {
  db.insert(schema.pushSubscriptions)
    .values({ endpoint: sub.endpoint, userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent: userAgent?.slice(0, 300) ?? null })
    .onConflictDoUpdate({
      target: schema.pushSubscriptions.endpoint,
      set: { userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent: userAgent?.slice(0, 300) ?? null },
    })
    .run();
}

export function deleteSubscriptionWith(db: Db, userId: string, endpoint?: string): number {
  const where = endpoint
    ? and(eq(schema.pushSubscriptions.userId, userId), eq(schema.pushSubscriptions.endpoint, endpoint))
    : eq(schema.pushSubscriptions.userId, userId);
  return db.delete(schema.pushSubscriptions).where(where).run().changes;
}

export function subscriptionCountWith(db: Db, userId: string): number {
  return db.select({ n: count() }).from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, userId)).get()?.n ?? 0;
}
