/**
 * Global setup (runs after the webServer is up, against the throwaway .e2e-data DB):
 *  1. creates the owner through the real POST /api/auth/signup (Origin header required) → desktop storage state,
 *  2. adds the other test accounts straight into the e2e DB (sign-up is closed after the owner),
 *  3. signs the mobile user in through POST /api/auth/login → mobile storage state,
 *  4. marks both main users onboarded, seeds the demo wardrobe for each (scripts/seed-demo.ts --user <id>)
 *     and adds one wishlist piece.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { request, type FullConfig } from "@playwright/test";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { eq } from "drizzle-orm";
import * as schema from "../src/lib/db/schema";
import { hashPassword } from "../src/lib/auth/password";
import { ACCOUNTS, AUTH_DIR, DATA_DIR, PASSWORD, type ProjectName } from "./helpers";

export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0].use.baseURL!;
  const origin = new URL(baseURL).origin;
  fs.mkdirSync(AUTH_DIR, { recursive: true });

  // 1 ── owner via the real sign-up endpoint
  const owner = await request.newContext({ baseURL, extraHTTPHeaders: { origin } });
  const signup = await owner.post("/api/auth/signup", {
    data: { email: ACCOUNTS.owner.email, displayName: ACCOUNTS.owner.name, password: PASSWORD },
  });
  if (!signup.ok()) throw new Error(`signup failed: ${signup.status()} ${await signup.text()}`);

  // 2 ── the other accounts, directly in the e2e DB
  const sqlite = new Database(path.join(DATA_DIR, "atelier.db"));
  const db = drizzle(sqlite, { schema });
  // Tables the app creates itself on first use (invites, temporary logins): drop the drizzle-pushed copies (invites, temporary logins, own API keys) so the
  // server's own CREATE TABLE runs, exactly as on a real data folder that never had `db:push`.
  sqlite.exec("DROP TABLE IF EXISTS invite_codes; DROP TABLE IF EXISTS temp_accounts; DROP TABLE IF EXISTS user_api_keys;");
  const hash = await hashPassword(PASSWORD);
  const extra = [ACCOUNTS.main.mobile, ACCOUNTS.fresh.desktop, ACCOUNTS.fresh.mobile, ACCOUNTS.onboard.desktop, ACCOUNTS.onboard.mobile];
  for (const a of extra) {
    const id = randomUUID();
    db.insert(schema.users).values({ id, email: a.email, displayName: a.name, passwordHash: hash }).run();
    db.insert(schema.profiles).values({ userId: id }).run();
  }
  const idOf = (email: string) => db.select().from(schema.users).where(eq(schema.users.email, email)).get()!.id;

  // 3 ── mobile user signs in through the API
  const mobile = await request.newContext({ baseURL, extraHTTPHeaders: { origin } });
  const login = await mobile.post("/api/auth/login", { data: { email: ACCOUNTS.main.mobile.email, password: PASSWORD } });
  if (!login.ok()) throw new Error(`login failed: ${login.status()} ${await login.text()}`);

  // 4 ── onboard + seed both main users
  const ctx: Record<ProjectName, typeof owner> = { desktop: owner, mobile };
  for (const p of ["desktop", "mobile"] as const) {
    const api = ctx[p];
    const r = await api.patch("/api/profile", {
      data: { onboardingStep: 6, measurements: { heightCm: 175, chestCm: 96, waistCm: 82, hipsCm: 98 } },
    });
    if (!r.ok()) throw new Error(`profile patch failed: ${r.status()} ${await r.text()}`);
    execFileSync("npx", ["tsx", "scripts/seed-demo.ts", "--user", idOf(ACCOUNTS.main[p].email)], {
      env: { ...process.env, ATELIER_DATA_DIR: DATA_DIR },
      stdio: "pipe",
    });
    const w = await api.post("/api/items", {
      data: { name: "Tan suede loafers", categoryGroup: "footwear", category: "loafers", brand: "Cordwain", price: 189, currency: "CAD", status: "wishlist" },
    });
    if (!w.ok()) throw new Error(`wishlist seed failed: ${w.status()} ${await w.text()}`);
    await api.storageState({ path: `${AUTH_DIR}/${p}.json` });
    await api.dispose();
  }
  sqlite.close();
}
