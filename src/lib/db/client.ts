import "server-only";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { DB_PATH } from "@/lib/server/paths";
import * as schema from "./schema";

const g = globalThis as unknown as { __atelierDb?: ReturnType<typeof drizzle<typeof schema>> };

function make() {
  const sqlite = new Database(DB_PATH);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  return drizzle(sqlite, { schema });
}

export const db = g.__atelierDb ?? (g.__atelierDb = make());
export { schema };
