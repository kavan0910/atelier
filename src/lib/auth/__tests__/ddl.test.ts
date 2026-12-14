import { describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { getTableConfig, type SQLiteTable } from "drizzle-orm/sqlite-core";
import * as schema from "@/lib/db/schema";
import { INVITE_CODES_DDL, TEMP_ACCOUNTS_DDL, USER_API_KEYS_DDL } from "../ddl";

/**
 * The live data folder gets these tables from the hand-written CREATE TABLE in ddl.ts, while `db:push` (and so the
 * e2e DB) builds them from the Drizzle schema. If the two disagree, every query fails on the live server only, as
 * invite codes did ("table invite_codes has no column named user_id"). Build them the live way and use them through
 * the schema.
 */
function liveDb() {
  const sqlite = new Database(":memory:");
  sqlite.pragma("foreign_keys = ON");
  sqlite.exec("CREATE TABLE users (id text PRIMARY KEY NOT NULL, email text NOT NULL UNIQUE, display_name text NOT NULL, password_hash text, created_at integer NOT NULL);");
  sqlite.exec(INVITE_CODES_DDL);
  sqlite.exec(TEMP_ACCOUNTS_DDL);
  sqlite.exec(USER_API_KEYS_DDL);
  return { sqlite, db: drizzle(sqlite, { schema }) };
}

const columnsOf = (sqlite: Database.Database, table: string) =>
  (sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string; notnull: number }[]).map((c) => `${c.name}${c.notnull ? "!" : ""}`).sort();

const schemaColumns = (t: SQLiteTable) =>
  getTableConfig(t)
    .columns.map((c) => `${c.name}${c.notNull ? "!" : ""}`)
    .sort();

describe("self-created tables match the Drizzle schema", () => {
  it.each([
    ["invite_codes", schema.inviteCodes],
    ["temp_accounts", schema.tempAccounts],
    ["user_api_keys", schema.userApiKeys],
  ] as const)("%s has the same columns and NOT NULLs", (name, table) => {
    const { sqlite } = liveDb();
    expect(columnsOf(sqlite, name)).toEqual(schemaColumns(table));
  });

  it("an invite code can be written and read through the schema on a live-style table", () => {
    const { db } = liveDb();
    db.insert(schema.users).values({ id: "owner", email: "o@example.com", displayName: "Owner" }).run();
    db.insert(schema.inviteCodes).values({ id: "inv1", codeHash: "h", hint: "XY", createdBy: "owner", createdAt: 1, expiresAt: 2 }).run();
    const row = db.select().from(schema.inviteCodes).get();
    expect(row).toMatchObject({ id: "inv1", createdBy: "owner", hint: "XY" });
  });
});
