import { expect, test } from "./fixtures";
import { content, isolate } from "./helpers";

test.beforeEach(async ({ page }) => {
  await isolate(page);
  await page.goto("/me");
  await expect(page.getByRole("region", { name: "Avatar studio" })).toBeVisible();
});

test("the portrait shows the line-drawn stand-in without a photo, with no errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.reload();
  const studio = page.getByRole("region", { name: "Avatar studio" });
  await expect(studio.locator('[data-portrait="figure"]')).toBeVisible();
  await expect(studio.getByText("Add a full-length front photo to see yourself here.")).toBeVisible();
  await expect(studio.getByRole("link", { name: "Add a photo" })).toHaveAttribute("href", "#photos-h");
  await expect(studio.getByText("Updates as you type")).toHaveCount(0);
  await expect(studio.locator("canvas")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a measurement change persists after reload", async ({ page }) => {
  const chest = page.getByLabel("Chest / bust", { exact: true });
  // Always differs from the saved value (an unchanged value sends no PATCH), always valid.
  const current = Number(await chest.inputValue()) || 0;
  const value = String(current === 96 ? 97 : 96);
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/profile") && r.request().method() === "PATCH");
  await chest.fill(value);
  expect((await saved).ok()).toBe(true);
  await expect(page.getByText("Saved", { exact: true }).first()).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Chest / bust", { exact: true })).toHaveValue(value);
  const { profile } = await (await page.request.get("/api/profile")).json();
  expect(profile.measurements.chestCm).toBe(Number(value));
});

test("AI settings: no keys, and only the person's own keys can be added", async ({ page, isMobile }) => {
  await page.getByRole("tab", { name: "Settings" }).click();
  const ai = page.getByRole("region", { name: "AI providers" });
  await ai.scrollIntoViewIfNeeded();
  await expect(ai.getByRole("heading", { name: "Your own API keys" })).toBeVisible();
  for (const id of ["gemini", "anthropic", "fashn"]) {
    const row = ai.locator(`[data-own-key="${id}"]`);
    await expect(row).toContainText("Not added");
    await expect(row.getByRole("button", { name: "Save" })).toBeDisabled(); // nothing pasted yet
  }
  // The desktop project is the owner: the server's keys (.env.local) show for them only. The mobile account isn't the
  // owner, so the server's keys and the .env.local how-to are never offered.
  const ownerOnly = [ai.getByRole("heading", { name: "Atelier's server keys" }), ai.getByText("How to add a key")];
  for (const l of ownerOnly) await expect(l).toHaveCount(isMobile ? 0 : 1);
  await expect(ai.getByText(/Off\. Looks use the built-in rules/)).toBeVisible();
  await expect(ai.getByText(/Off\. Try-on needs a Gemini or FASHN key/)).toBeVisible();
});

test("notification settings render with a graceful push message", async ({ page }) => {
  await page.getByRole("tab", { name: "Settings" }).click();
  const card = page.getByRole("heading", { name: "The morning look" });
  await card.scrollIntoViewIfNeeded();
  await expect(card).toBeVisible();
  // Headless Chrome may or may not support push; the server has no VAPID keys either way.
  await expect(
    content(page).getByText(/Push isn’t set up on the server yet|doesn't support Web Push|need a secure connection|Home Screen app/).first(),
  ).toBeVisible();
  await expect(content(page).getByRole("button", { name: "Enable" })).toBeDisabled();
  await expect(content(page).getByText("Not receiving notifications")).toBeVisible();
});

test("the profile is split into tabs, each reachable by hash, and the style guide is personalised", async ({ page }) => {
  const tabs = page.getByRole("tablist", { name: "Profile sections" });
  // The owner (desktop project) also gets Friends: invites, temporary logins and people.
  const base = ["Portrait", "Photos", "Style", "Mirror check", "Settings"];
  await expect(tabs.getByRole("tab")).toHaveText(test.info().project.name === "desktop" ? [...base, "Friends"] : base);
  await expect(tabs.getByRole("tab", { name: "Portrait" })).toHaveAttribute("aria-selected", "true");
  // Only the active tab renders, so the page is short.
  await expect(page.getByRole("heading", { name: "Photos of you" })).toHaveCount(0);
  await tabs.getByRole("tab", { name: "Style" }).click();
  await expect(page).toHaveURL(/#style$/);
  await expect(page.getByRole("heading", { name: "Style guide" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "For your build" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Use for my stylist" })).toBeVisible();
  // The old section anchor still opens the right tab.
  await page.goto("/me#photos-h");
  await expect(page.getByRole("heading", { name: "Photos of you" })).toBeVisible();
});
