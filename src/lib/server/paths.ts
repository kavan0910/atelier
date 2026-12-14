import "server-only";
import path from "node:path";
import fs from "node:fs";

/** Root for all personal data. Git-ignored. Never write user data anywhere else. */
// turbopackIgnore: the data folder is runtime state, not code. Without it Turbopack traces the whole project from
// here and fails when ./data is a symlink out of the repo (the real data lives outside iCloud-synced ~/Documents).
export const DATA_DIR = path.resolve(/* turbopackIgnore: true */ process.env.ATELIER_DATA_DIR ?? "./data");
export const UPLOADS_DIR = path.join(DATA_DIR, "uploads");
export const DB_PATH = path.join(DATA_DIR, "atelier.db");

for (const d of [DATA_DIR, UPLOADS_DIR]) fs.mkdirSync(d, { recursive: true });

/** Resolve a stored relative path safely inside DATA_DIR (prevents path traversal). */
export function resolveData(rel: string): string {
  const p = path.resolve(DATA_DIR, rel);
  if (!p.startsWith(DATA_DIR + path.sep)) throw new Error("path escapes data dir");
  return p;
}
