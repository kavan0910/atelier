import "server-only";
/** App wiring for the mirror check: sharp sanitising and opt-in history storage under the user's folder. */
import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db/client";
import { DATA_DIR, UPLOADS_DIR } from "@/lib/server/paths";
import type { MirrorDeps } from "./service";
import { sanitizeSelfie } from "./sanitize";

export const saveToHistory: MirrorDeps["saveToHistory"] = async (userId, jpeg, critique, meta) => {
  const dir = path.join(UPLOADS_DIR, userId.replace(/[^a-zA-Z0-9_-]/g, "_"), "mirror");
  await fs.mkdir(dir, { recursive: true });
  const base = `${new Date().toISOString().slice(0, 10)}-${randomBytes(4).toString("hex")}`;
  await fs.writeFile(path.join(dir, `${base}.jpg`), jpeg);
  // Sidecar so a future history view can list past checks without a table.
  await fs.writeFile(path.join(dir, `${base}.json`), JSON.stringify({ createdAt: Date.now(), ...meta, critique }, null, 2));
  return path.relative(DATA_DIR, path.join(dir, `${base}.jpg`)).split(path.sep).join("/");
};

export function appMirrorDeps(): MirrorDeps {
  return { db, sanitize: sanitizeSelfie, saveToHistory };
}
