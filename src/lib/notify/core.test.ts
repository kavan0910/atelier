import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import {
  deleteSubscriptionWith,
  listNotificationsWith,
  markReadWith,
  notifyWith,
  safeUrl,
  saveSubscriptionWith,
  subscriptionCountWith,
  unreadCountWith,
  type Db,
  type PushSender,
} from "./core";

function makeDb(): Db {
  const sqlite = new Database(":memory:");
  sqlite.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, password_hash TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE push_subscriptions (endpoint TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, user_agent TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE notifications (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, url TEXT, dedupe_key TEXT, read_at INTEGER, created_at INTEGER NOT NULL);
    INSERT INTO users (id, email, display_name, created_at) VALUES ('u1', 'a@x', 'A', 0), ('u2', 'b@x', 'B', 0);
  `);
  return drizzle(sqlite, { schema });
}

const sub = (n: number, user = "u1") => ({ endpoint: `https://push.example.com/${user}/${n}`, keys: { p256dh: `p${n}`, auth: `a${n}` } });

let db: Db;
beforeEach(() => {
  db = makeDb();
});

describe("notifyWith", () => {
  it("inserts, pushes to every subscription of that user only, and dedupes by key", async () => {
    saveSubscriptionWith(db, "u1", sub(1));
    saveSubscriptionWith(db, "u1", sub(2));
    saveSubscriptionWith(db, "u2", sub(3, "u2"));
    const send = vi.fn<PushSender>(async () => {});
    const n = { kind: "deal" as const, title: "Price drop", body: "Coat −20%", url: "/shop", dedupeKey: "deal:coat:120" };

    const first = await notifyWith(db, send, "u1", n);
    expect(first).toMatchObject({ status: "sent", pushed: 2, failed: 0, removed: 0 });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls.map((c) => c[0].endpoint).sort()).toEqual([sub(1).endpoint, sub(2).endpoint]);
    expect(send.mock.calls[0][1]).toMatchObject({ title: "Price drop", url: "/shop", tag: "deal:coat:120" });

    expect(await notifyWith(db, send, "u1", n)).toEqual({ status: "duplicate" });
    expect(send).toHaveBeenCalledTimes(2);
    expect(listNotificationsWith(db, "u1")).toHaveLength(1);

    // Same key for another user is independent.
    expect((await notifyWith(db, send, "u2", n)).status).toBe("sent");
  });

  it("does not dedupe notifications without a key", async () => {
    await notifyWith(db, null, "u1", { kind: "system", title: "a", body: "b" });
    await notifyWith(db, null, "u1", { kind: "system", title: "a", body: "b" });
    expect(listNotificationsWith(db, "u1")).toHaveLength(2);
  });

  it("deletes subscriptions that answer 404/410 and keeps ones with transient errors", async () => {
    [1, 2, 3, 4].forEach((i) => saveSubscriptionWith(db, "u1", sub(i)));
    const send: PushSender = async (t) => {
      if (t.endpoint.endsWith("/1")) throw Object.assign(new Error("gone"), { statusCode: 410 });
      if (t.endpoint.endsWith("/2")) throw Object.assign(new Error("not found"), { statusCode: 404 });
      if (t.endpoint.endsWith("/3")) throw Object.assign(new Error("busy"), { statusCode: 503 });
    };
    const r = await notifyWith(db, send, "u1", { kind: "morning", title: "Today", body: "x" });
    expect(r).toMatchObject({ status: "sent", pushed: 1, failed: 3, removed: 2 });
    expect(subscriptionCountWith(db, "u1")).toBe(2);
  });

  it("still records in-app when push isn't configured, with a safe same-origin URL", async () => {
    await notifyWith(db, null, "u1", { kind: "system", title: "t", body: "b", url: "https://evil.example" });
    expect(listNotificationsWith(db, "u1")[0].url).toBe("/today");
    expect(safeUrl("//evil")).toBe("/today");
    expect(safeUrl("/plan")).toBe("/plan");
  });
});

describe("read state + subscriptions", () => {
  it("counts unread and marks read (some or all), scoped by user", async () => {
    const a = await notifyWith(db, null, "u1", { kind: "system", title: "1", body: "" });
    await notifyWith(db, null, "u1", { kind: "system", title: "2", body: "" });
    await notifyWith(db, null, "u2", { kind: "system", title: "3", body: "" });
    expect(unreadCountWith(db, "u1")).toBe(2);
    if (a.status !== "sent") throw new Error();
    expect(markReadWith(db, "u2", [a.id])).toBe(0);
    expect(markReadWith(db, "u1", [a.id])).toBe(1);
    expect(unreadCountWith(db, "u1")).toBe(1);
    expect(markReadWith(db, "u1")).toBe(1);
    expect(unreadCountWith(db, "u1")).toBe(0);
    expect(unreadCountWith(db, "u2")).toBe(1);
  });

  it("upserts subscriptions by endpoint and deletes per device or all", () => {
    saveSubscriptionWith(db, "u1", sub(1));
    saveSubscriptionWith(db, "u1", { ...sub(1), keys: { p256dh: "new", auth: "new" } });
    saveSubscriptionWith(db, "u1", sub(2));
    expect(subscriptionCountWith(db, "u1")).toBe(2);
    expect(deleteSubscriptionWith(db, "u2", sub(1).endpoint)).toBe(0);
    expect(deleteSubscriptionWith(db, "u1", sub(1).endpoint)).toBe(1);
    expect(deleteSubscriptionWith(db, "u1")).toBe(1);
  });
});
