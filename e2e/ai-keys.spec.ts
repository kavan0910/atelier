import path from "node:path";
import Database from "better-sqlite3";
import { expect, test } from "./fixtures";
import { DATA_DIR, isolate } from "./helpers";

/**
 * People's own AI keys (Me → AI). The suite's server has no keys of its own, so a key saved here is the only thing
 * that can turn AI on for this account. The key is stored encrypted and never comes back from the API.
 */
test.beforeEach(async ({ page }) => isolate(page));

test("a person saves their own key: AI turns on for them, the key is encrypted and never shown", async ({ page, baseURL, isMobile }) => {
  test.skip(isMobile, "one project is enough for the API flow");
  const origin = new URL(baseURL!).origin;
  const headers = { origin, "content-type": "application/json" };
  const KEY = "AIzaSyE2E-test-key-0000000000000wxyz";

  const before = await (await page.request.get("/api/ai")).json();
  expect(before.status.text).toBeNull();
  expect(before.keys.saved.gemini).toBeNull();

  // Junk is refused.
  const bad = await page.request.put("/api/ai/keys", { headers, data: { provider: "gemini", key: "not a key" } });
  expect(bad.status()).toBe(400);

  const put = await page.request.put("/api/ai/keys", { headers, data: { provider: "gemini", key: KEY } });
  expect(put.ok()).toBe(true);
  const putBody = await put.text();
  expect(putBody).not.toContain(KEY);
  expect(JSON.parse(putBody).saved.gemini).toBe("…wxyz");

  const after = await page.request.get("/api/ai");
  const afterBody = await after.text();
  expect(afterBody).not.toContain(KEY);
  const a = JSON.parse(afterBody);
  expect(a.status.configured.gemini).toBe(true);
  expect(a.status.text).toBe("gemini");

  // Encrypted at rest: the plain key is nowhere in the row.
  const sqlite = new Database(path.join(DATA_DIR, "atelier.db"), { readonly: true });
  const rows = sqlite.prepare("SELECT secret, hint FROM user_api_keys WHERE provider = 'gemini'").all() as { secret: string; hint: string }[];
  sqlite.close();
  expect(rows.length).toBeGreaterThan(0);
  for (const r of rows) {
    expect(r.secret).not.toContain(KEY);
    expect(r.secret.startsWith("v1.")).toBe(true);
  }

  // The settings screen shows the hint, not the key.
  await page.goto("/me#settings");
  const row = page.locator('[data-own-key="gemini"]');
  await expect(row.getByText("Saved …wxyz")).toBeVisible();
  await expect(page.locator("body")).not.toContainText(KEY);

  // Removing it turns AI off again.
  const del = await page.request.delete("/api/ai/keys", { headers, data: { provider: "gemini" } });
  expect(del.ok()).toBe(true);
  const gone = await (await page.request.get("/api/ai")).json();
  expect(gone.keys.saved.gemini).toBeNull();
  expect(gone.status.text).toBeNull();
});

test("saving a key needs a signed-in account and a same-site request", async ({ browser, baseURL, isMobile }) => {
  test.skip(isMobile, "one project is enough for the API flow");
  const anon = await browser.newContext({ storageState: { cookies: [], origins: [] }, baseURL });
  const r = await anon.request.put("/api/ai/keys", { headers: { origin: new URL(baseURL!).origin, "content-type": "application/json" }, data: { provider: "gemini", key: "AIzaSyE2E-test-key-0000000000000abcd" } });
  // Refused before anything is saved (401/403 from the API, or 405 when the sign-in guard redirects first).
  expect(r.ok()).toBe(false);
  expect(r.status()).toBeGreaterThanOrEqual(400);
  await anon.close();
});
