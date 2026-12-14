import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";

const h = vi.hoisted(() => ({ db: null as unknown, notify: vi.fn(async () => {}) }));

vi.mock("@/lib/db/client", async () => {
  const s = await import("../db/schema");
  return {
    schema: s,
    get db() {
      return h.db;
    },
  };
});
vi.mock("@/lib/notify", () => ({ notify: h.notify }));
vi.mock("./fx", () => ({ getRates: async () => ({ base: "CAD", rates: { CAD: 1, INR: 60 }, source: "cache", fetchedAt: 0 }) }));

const { runPriceChecks, getFailureStates, MAX_FAILURES, PER_HOST_DELAY_MS } = await import("./prices");

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 28, 12);

function makeDb() {
  const sqlite = new Database(":memory:");
  sqlite.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, password_hash TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE profiles (user_id TEXT PRIMARY KEY, body_frame TEXT NOT NULL DEFAULT 'neutral', measurements TEXT NOT NULL DEFAULT '{}', skin_tone TEXT, hair_color TEXT, hair_style TEXT,
      body_photos TEXT NOT NULL DEFAULT '{}', face_photos TEXT NOT NULL DEFAULT '[]', taste_profile TEXT NOT NULL DEFAULT '', style_quiz TEXT NOT NULL DEFAULT '[]',
      onboarding_step INTEGER NOT NULL DEFAULT 0, settings TEXT NOT NULL DEFAULT '{}', updated_at INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE items (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending_review', name TEXT NOT NULL DEFAULT '', category_group TEXT NOT NULL,
      category TEXT NOT NULL, subcategory TEXT, colors TEXT NOT NULL DEFAULT '[]', pattern TEXT, fabric TEXT,
      warmth INTEGER NOT NULL DEFAULT 3, formality INTEGER NOT NULL DEFAULT 3, seasons TEXT NOT NULL DEFAULT '[]',
      occasions TEXT NOT NULL DEFAULT '[]', fit TEXT, brand TEXT, price REAL, currency TEXT, purchased_at INTEGER,
      condition TEXT, embellishment TEXT NOT NULL DEFAULT '[]', set_id TEXT, metal_tone TEXT, statement_level INTEGER,
      laundry TEXT NOT NULL DEFAULT 'clean', worn_at INTEGER, wear_count INTEGER NOT NULL DEFAULT 0, cooldown_days INTEGER,
      original_image TEXT, cutout_image TEXT, source_url TEXT, target_price REAL, last_price REAL, last_checked_at INTEGER,
      price_tracking INTEGER NOT NULL DEFAULT 1, notes TEXT, ai_confidence REAL, created_at INTEGER NOT NULL
    );
    CREATE TABLE price_checks (id TEXT PRIMARY KEY, item_id TEXT NOT NULL, price REAL NOT NULL, currency TEXT NOT NULL, checked_at INTEGER NOT NULL);
    CREATE TABLE job_runs (name TEXT PRIMARY KEY, last_run_at INTEGER, last_status TEXT, last_error TEXT);
    INSERT INTO users (id, email, display_name, created_at) VALUES ('u1', 'a@x', 'A', 0);
  `);
  return drizzle(sqlite, { schema });
}

type Db = ReturnType<typeof makeDb>;
let db: Db;

function wish(id: string, o: Partial<typeof schema.items.$inferInsert> = {}) {
  db.insert(schema.items).values({ id, userId: "u1", status: "wishlist", name: id, categoryGroup: "top", category: "shirt", currency: "INR", sourceUrl: `https://shop.example.com/${id}`, ...o }).run();
}
const checks = (id: string) => db.select().from(schema.priceChecks).all().filter((c) => c.itemId === id);
const item = (id: string) => db.select().from(schema.items).all().find((i) => i.id === id)!;

beforeEach(() => {
  db = makeDb();
  h.db = db;
  h.notify.mockClear();
});

describe("runPriceChecks", () => {
  it("records checks, updates lastPrice and alerts on a deal (drop ≥ 15% within budget)", async () => {
    db.insert(schema.profiles).values({ userId: "u1", settings: { budgets: { INR: 5000 } } }).run();
    wish("a", { price: 2000 });
    db.insert(schema.priceChecks).values({ id: "p0", itemId: "a", price: 2000, currency: "INR", checkedAt: NOW - 5 * DAY }).run();
    const r = await runPriceChecks({ now: NOW, sleep: async () => {}, fetchPrice: async () => ({ price: 1600, currency: "INR" }) });
    expect(r).toMatchObject({ checked: 1, failed: 0, deals: 1 });
    expect(checks("a")).toHaveLength(2);
    expect(item("a")).toMatchObject({ lastPrice: 1600, lastCheckedAt: NOW });
    expect(h.notify).toHaveBeenCalledWith("u1", expect.objectContaining({ kind: "deal", dedupeKey: "deal:a:1600", url: "/shop" }));
  });

  it("does not alert when the price is over the remaining budget", async () => {
    db.insert(schema.profiles).values({ userId: "u1", settings: { budgets: { INR: 1000 } } }).run();
    wish("a", { price: 2000 });
    await runPriceChecks({ now: NOW, sleep: async () => {}, fetchPrice: async () => ({ price: 1600, currency: "INR" }) });
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("converts a foreign-currency page price into the item's currency", async () => {
    wish("a", { price: 6000, targetPrice: 5000 });
    await runPriceChecks({ now: NOW, sleep: async () => {}, fetchPrice: async () => ({ price: 80, currency: "CAD" }) });
    expect(item("a").lastPrice).toBe(4800);
    expect(checks("a")[0]).toMatchObject({ price: 4800, currency: "INR" });
    expect(h.notify).toHaveBeenCalledOnce();
  });

  it("skips untracked, owned and link-less items", async () => {
    wish("off", { priceTracking: false });
    wish("owned", { status: "owned" });
    wish("nolink", { sourceUrl: null });
    const fetchPrice = vi.fn(async () => ({ price: 1, currency: "INR" }));
    await runPriceChecks({ now: NOW, sleep: async () => {}, fetchPrice });
    expect(fetchPrice).not.toHaveBeenCalled();
  });

  it("waits between requests to the same host", async () => {
    wish("a");
    wish("b");
    wish("c", { sourceUrl: "https://other.example.org/c" });
    const sleeps: number[] = [];
    await runPriceChecks({ now: NOW, sleep: async (ms) => void sleeps.push(ms), fetchPrice: async () => ({ price: 100, currency: "INR" }) });
    expect(sleeps).toHaveLength(2);
    expect(Math.max(...sleeps)).toBeGreaterThan(PER_HOST_DELAY_MS - 1000);
  });

  it("pauses an item after N consecutive failures and resumes the count on success", async () => {
    wish("bad");
    const boom = async () => {
      throw new Error("Couldn't find a price on the page.");
    };
    for (let i = 0; i < MAX_FAILURES; i++) await runPriceChecks({ now: NOW + i, sleep: async () => {}, fetchPrice: boom });
    expect(getFailureStates(["bad"]).get("bad")).toMatchObject({ failures: MAX_FAILURES, paused: true });
    const fetchPrice = vi.fn(async () => ({ price: 100, currency: "INR" }));
    const r = await runPriceChecks({ now: NOW + DAY, sleep: async () => {}, fetchPrice });
    expect(r.skipped).toBe(1);
    expect(fetchPrice).not.toHaveBeenCalled();
    // retried weekly
    await runPriceChecks({ now: NOW + 8 * DAY, sleep: async () => {}, fetchPrice });
    expect(fetchPrice).toHaveBeenCalledOnce();
    expect(getFailureStates(["bad"]).has("bad")).toBe(false);
  });
});
