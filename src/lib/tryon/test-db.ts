/** In-memory SQLite with the tables the try-on, portrait and mirror tests touch. Test-only helper. */
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "../db/schema";
import type { Db } from "../wardrobe/core";

export function makeTestDb(): Db {
  const sqlite = new Database(":memory:");
  sqlite.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, password_hash TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE profiles (
      user_id TEXT PRIMARY KEY, body_frame TEXT NOT NULL DEFAULT 'neutral', measurements TEXT NOT NULL DEFAULT '{}',
      skin_tone TEXT, hair_color TEXT, hair_style TEXT, body_photos TEXT NOT NULL DEFAULT '{}', face_photos TEXT NOT NULL DEFAULT '[]',
      taste_profile TEXT NOT NULL DEFAULT '', style_quiz TEXT NOT NULL DEFAULT '[]', onboarding_step INTEGER NOT NULL DEFAULT 0,
      settings TEXT NOT NULL DEFAULT '{}', updated_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE items (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending_review', name TEXT NOT NULL DEFAULT '',
      category_group TEXT NOT NULL, category TEXT NOT NULL, subcategory TEXT, colors TEXT NOT NULL DEFAULT '[]', pattern TEXT, fabric TEXT,
      warmth INTEGER NOT NULL DEFAULT 3, formality INTEGER NOT NULL DEFAULT 3, seasons TEXT NOT NULL DEFAULT '[]',
      occasions TEXT NOT NULL DEFAULT '[]', fit TEXT, brand TEXT, price REAL, currency TEXT, purchased_at INTEGER,
      condition TEXT, embellishment TEXT NOT NULL DEFAULT '[]', set_id TEXT, metal_tone TEXT, statement_level INTEGER,
      laundry TEXT NOT NULL DEFAULT 'clean', worn_at INTEGER, wear_count INTEGER NOT NULL DEFAULT 0, cooldown_days INTEGER,
      original_image TEXT, cutout_image TEXT, source_url TEXT, target_price REAL, last_price REAL, last_checked_at INTEGER,
      price_tracking INTEGER NOT NULL DEFAULT 1, notes TEXT, ai_confidence REAL, created_at INTEGER NOT NULL
    );
    CREATE TABLE portraits (key TEXT PRIMARY KEY, user_id TEXT NOT NULL, item_key TEXT NOT NULL, angle TEXT NOT NULL, image_path TEXT NOT NULL, prompt_version INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE try_on_cache (key TEXT PRIMARY KEY, user_id TEXT NOT NULL, image_path TEXT NOT NULL, provider TEXT, item_ids TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL);
    CREATE TABLE ai_usage (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, provider TEXT NOT NULL, task TEXT NOT NULL, model TEXT NOT NULL, kind TEXT NOT NULL, image_size TEXT, ok INTEGER NOT NULL, tokens TEXT, images INTEGER, searches INTEGER, created_at INTEGER NOT NULL);
    INSERT INTO users (id, email, display_name, created_at) VALUES ('u1', 'a@x', 'A', 0), ('u2', 'b@x', 'B', 0);
  `);
  return drizzle(sqlite, { schema });
}

let n = 0;
export function addItem(db: Db, userId: string, v: Partial<typeof schema.items.$inferInsert> & Pick<typeof schema.items.$inferInsert, "categoryGroup">) {
  const id = v.id ?? `itm_${++n}`;
  db.insert(schema.items).values({ category: v.categoryGroup, status: "owned", originalImage: `uploads/${userId}/${id}.webp`, ...v, id, userId }).run();
  return id;
}
