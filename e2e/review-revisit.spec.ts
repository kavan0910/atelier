import { expect, test } from "./fixtures";
import { content, isolate } from "./helpers";

/**
 * Regression: the router keeps a visited page's client state alive. After reviewing (discarding) one piece, adding
 * another and opening review again showed the old finished queue ("Nothing is waiting… 0 kept, 1 discarded")
 * instead of the new piece. Uses client-side navigation (clicks), like the app; a full reload would hide the bug.
 */
test("opening review again after a discard shows the newly added piece", async ({ page }) => {
  await isolate(page);
  const add = (name: string) => page.request.post("/api/items", { data: { name, categoryGroup: "top", category: "polo" } });

  expect((await add("Revisit alpha polo")).ok()).toBe(true);
  await page.goto("/add");
  await content(page).getByRole("button", { name: /^Review \d+ pieces?$/ }).first().click();
  // Discard everything waiting (earlier specs may have left pieces ahead of ours), so the queue ends empty.
  const discard = content(page).getByRole("button", { name: "Discard" });
  await expect(discard).toBeVisible();
  while (await discard.isVisible().catch(() => false)) {
    await discard.click();
    await page.waitForTimeout(400);
  }
  await expect(content(page).getByText("Nothing is waiting for review.")).toBeVisible();

  expect((await add("Revisit beta polo")).ok()).toBe(true);
  await content(page).getByRole("link", { name: "Add more" }).click();
  await expect(page).toHaveURL(/\/add$/);
  await content(page).getByRole("button", { name: /^Review 1 piece$/ }).click();

  await expect(content(page).getByRole("heading", { name: "Revisit beta polo" })).toBeVisible();
  await expect(content(page).getByText("Nothing is waiting for review.")).toHaveCount(0);
  await content(page).getByRole("button", { name: "Discard" }).click();
});
