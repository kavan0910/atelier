import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import * as schema from "../../src/lib/db/schema";

let ddl: string[] | null = null;

/** DDL generated from the real Drizzle schema, so test databases never drift from production. */
export async function schemaDDL(): Promise<string[]> {
  if (ddl) return ddl;
  const empty = await generateSQLiteDrizzleJson({});
  const current = await generateSQLiteDrizzleJson(schema as unknown as Record<string, unknown>);
  ddl = await generateSQLiteMigration(empty, current);
  return ddl;
}

/** Fresh in-memory SQLite with the full Atelier schema. */
export async function makeTestDb() {
  const sqlite = new Database(":memory:");
  sqlite.pragma("foreign_keys = ON");
  for (const stmt of await schemaDDL()) sqlite.exec(stmt);
  return { sqlite, db: drizzle(sqlite, { schema }) };
}
