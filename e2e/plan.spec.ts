import { expect, test } from "./fixtures";
import { isolate } from "./helpers";

test.beforeEach(async ({ page }) => {
  await isolate(page);
  // City search is a browser call to our own API (which would hit Open-Meteo server-side): stub it.
  await page.route(/\/api\/weather\?q=/, (r) =>
    r.fulfill({ json: { results: [{ name: "Goa, India", lat: 15.3, lon: 74.12 }, { name: "Goa, Camarines Sur, Philippines", lat: 13.7, lon: 123.49 }] } }),
  );
  await page.goto("/plan");
});

test("agenda renders the fortnight", async ({ page }) => {
  await expect(page.getByRole("heading", { name: "Plan", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Next 14 days" })).toBeVisible();
  // No calendar connected yet: the agenda invites you to connect one.
  await expect(page.getByText("No calendar connected", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Connect a calendar" })).toHaveAttribute("href", "#calendars");
  const nav = page.getByRole("navigation", { name: "Plan sections" });
  await expect(nav.getByRole("link")).toHaveText([/Agenda/, /Trips/, /Worn/, /Calendars/]);
});

test("create a trip, build its capsule and keep packing ticks", async ({ page }) => {
  await page.getByRole("button", { name: /New trip/ }).click();
  const editor = page.getByRole("dialog", { name: "New trip" });
  await editor.getByLabel("Destination city").fill("Goa");
  await editor.getByRole("button", { name: "Search" }).click();
  await editor.getByRole("button", { name: "Goa, India" }).click();
  await expect(editor.getByText("Goa, India")).toBeVisible();

  const built = page.waitForResponse((r) => /\/api\/trips\/[^/]+\/capsule$/.test(r.url()), { timeout: 30_000 });
  await editor.getByRole("button", { name: "Build my capsule" }).click();
  expect((await built).ok()).toBe(true);

  // The trip detail opens with the capsule (forecast may or may not be reachable from the server — either is fine).
  const detail = page.getByRole("dialog", { name: "Goa" });
  await expect(detail.getByText("Packing list")).toBeVisible({ timeout: 20_000 });
  await expect(detail.getByText(/^\d+ pieces$/)).toBeVisible();
  const boxes = detail.getByRole("checkbox");
  // count() does not wait: let the list render (at least three lines) before counting.
  await expect(boxes.nth(2)).toBeVisible();
  expect(await boxes.count()).toBeGreaterThan(2);

  // The visible label ends with a decorative capsule number ("01"), which isn't part of the accessible name.
  const label = (await detail.locator("li label").first().innerText()).trim().replace(/\s+\d{2}$/, "");
  const saved = page.waitForResponse((r) => /\/api\/trips\/[^/]+$/.test(r.url()) && r.request().method() === "PATCH");
  await boxes.first().check();
  expect((await saved).ok()).toBe(true);
  await expect(boxes.first()).toBeChecked();

  // Persisted: reload, reopen the trip, the same line is still ticked.
  await page.reload();
  await page.getByText("Goa", { exact: true }).click();
  const again = page.getByRole("dialog", { name: "Goa" });
  await expect(again.getByRole("checkbox", { name: label })).toBeChecked();
  await expect(again.getByRole("checkbox").nth(1)).not.toBeChecked();
});

test("adding a calendar validates the link", async ({ page }) => {
  const url = page.getByLabel("iCal link");
  await url.scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: "Connect" })).toBeDisabled();
  for (const bad of ["not a calendar link", "ftp://example.com/cal.ics", "http://127.0.0.1/cal.ics"]) {
    await url.fill(bad);
    const res = page.waitForResponse((r) => r.url().endsWith("/api/calendar") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Connect" }).click();
    const r = await res;
    expect(r.status()).toBe(400);
    const { error } = (await r.json()) as { error: string };
    expect(error).toBeTruthy();
    await expect(page.getByText(error, { exact: true })).toBeVisible();
  }
  await expect(page.getByText("No calendars connected yet.")).toBeVisible();
});
