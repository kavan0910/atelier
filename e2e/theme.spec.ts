import { expect, test } from "./fixtures";
import { isolate } from "./helpers";

const room = (page: import("@playwright/test").Page) =>
  page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--room").trim());

test.beforeEach(async ({ page }) => {
  await isolate(page);
});

test("System follows the device, then Light and Dark stick across reloads", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/me#settings");
  const group = page.getByRole("radiogroup", { name: "Theme" });
  await expect(group.getByRole("radio", { name: /System/ })).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.*/);
  expect(await room(page)).toBe("#f3f4f6");

  await group.getByRole("radio", { name: /Dark/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  // Applied before first paint by the head script, and the setting shows the choice.
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio", { name: /Dark/ })).toHaveAttribute("aria-checked", "true");
  expect(await room(page)).toBe("#131416");

  await page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio", { name: /Light/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.goto("/today");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  // Back to System: the stored choice is cleared and the device decides again.
  await page.goto("/me#settings");
  await page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio", { name: /System/ }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.*/);
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await room(page)).toBe("#131416");
});
