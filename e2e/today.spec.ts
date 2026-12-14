import { expect, test } from "./fixtures";
import { batchFingerprint, isolate, lookItemNames, waitForLooks } from "./helpers";

test.beforeEach(async ({ page }) => {
  await isolate(page);
  await page.goto("/today");
});

test("three looks stand in the lineup and the strip switches between them", async ({ page }) => {
  const strip = await waitForLooks(page);
  await expect(strip).toHaveText([/Safe/, /02/, /03/]);
  for (const tier of ["Safe", "Elevated", "Wildcard"]) {
    const look = page.getByRole("article", { name: `${tier} look` });
    await expect(look).toHaveCount(1);
    expect((await lookItemNames(page, tier as "Safe")).length).toBeGreaterThanOrEqual(2);
  }
  await expect(strip.nth(0)).toHaveAttribute("aria-current", "step");
  await strip.nth(2).click();
  await expect(strip.nth(2)).toHaveAttribute("aria-current", "step");
  await expect(page.getByRole("article", { name: "Wildcard look" })).toBeInViewport();
  await expect(page.getByRole("region", { name: "In this look" })).toContainText("03/03 Wildcard");
  // Arrow keys move the lineup too.
  await page.getByRole("region", { name: "Today's looks" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(strip.nth(1)).toHaveAttribute("aria-current", "step");
  await expect(strip.nth(0)).not.toHaveAttribute("aria-current", "step");
});

test("a pin pushes in to its piece and highlights its row", async ({ page }) => {
  await waitForLooks(page);
  const lineup = page.getByRole("region", { name: "Today's looks" });
  const pin = lineup.getByRole("button", { name: /^1, / });
  await pin.click();
  await expect(pin).toHaveAttribute("aria-pressed", "true");
  const panel = page.getByRole("region", { name: "In this look" });
  await expect(panel.getByRole("listitem").first().getByRole("button")).toHaveAttribute("aria-pressed", "true");
  await lineup.getByRole("button", { name: "Zoom out" }).click();
  await expect(pin).toHaveAttribute("aria-pressed", "false");
});

test("without a location the weather degrades gracefully", async ({ page }) => {
  await waitForLooks(page);
  await expect(page.getByRole("button", { name: /Set location|Weather off/ })).toBeVisible();
});

test("changing the occasion regenerates the looks", async ({ page }) => {
  await waitForLooks(page);
  const group = page.getByRole("group", { name: "Occasion" });
  const target = (await group.getByRole("button", { name: "Office", exact: true }).getAttribute("aria-pressed")) === "true" ? "Date" : "Office";
  // Either already composed (often in the background) or composed now: a draft first, then the stylist's looks.
  const asked = page.waitForResponse((r) => r.url().includes("/api/looks") && (r.request().method() === "POST" ? JSON.parse(r.request().postData() ?? "{}").occasion === target : r.url().includes(`occasion=${target}`)));
  await group.getByRole("button", { name: target, exact: true }).click();
  expect((await asked).ok()).toBe(true);
  await expect(group.getByRole("button", { name: target, exact: true })).toHaveAttribute("aria-pressed", "true");
  await waitForLooks(page);
});

test("after the first looks, likely occasions are composed in the background so switching is instant", async ({ page }) => {
  await waitForLooks(page);
  const today = await page.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  // A fresh compose asks for the pre-compose…
  const res = await page.request.post("/api/looks", { data: { date: today, occasion: "Gym", prefetch: true } });
  expect(res.ok()).toBe(true);
  // …and the likely occasions (Casual, Date, Office by default) then have looks waiting.
  await expect.poll(async () => (await (await page.request.get(`/api/looks?date=${today}&occasion=Casual`)).json()).batch?.looks?.length ?? 0, { timeout: 20_000 }).toBeGreaterThan(0);
  // A quick draft is marked as one and never counts as the finished looks.
  const draft = await (await page.request.post("/api/looks", { data: { date: today, occasion: "Travel", quick: true } })).json();
  expect(draft.batch.draft).toBe(true);
});

test("thumbs up is recorded", async ({ page }) => {
  await waitForLooks(page);
  const panel = page.getByRole("region", { name: "In this look" });
  const like = panel.getByRole("button", { name: "Like this look" });
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/feedback") && r.request().method() === "POST");
  await like.click();
  expect((await saved).status()).toBe(201);
  await expect(like).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Noted. More looks like this one.")).toBeVisible();
});

test("reshuffle gives a different batch", async ({ page }) => {
  await waitForLooks(page);
  const before = await batchFingerprint(page);
  const reshuffled = page.waitForResponse((r) => r.url().includes("/api/looks/reshuffle"));
  await page.getByRole("button", { name: "Reshuffle" }).click();
  expect((await reshuffled).ok()).toBe(true);
  await waitForLooks(page);
  await expect.poll(() => batchFingerprint(page)).not.toBe(before);
});

test("Wore it sends the washable pieces to the laundry", async ({ page }) => {
  await waitForLooks(page);
  const panel = page.getByRole("region", { name: "In this look" });
  const names = await lookItemNames(page, "Safe");
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/feedback") && r.request().method() === "POST");
  await panel.getByRole("button", { name: "Wore it" }).click();
  expect((await saved).status()).toBe(201);
  await expect(panel.getByRole("button", { name: "Worn today" })).toBeDisabled();
  await expect(page.getByText("Logged as worn. Washable pieces moved to the laundry.")).toBeVisible();

  // Wardrobe → Filters → Laundry: "laundry" lists at least one of the pieces just worn.
  await page.goto("/wardrobe");
  await expect(page.getByText(/in laundry/)).toBeVisible();
  await page.getByRole("button", { name: /^Filters/ }).click();
  const sheet = page.getByRole("dialog", { name: "Filter" });
  await sheet.getByRole("button", { name: "laundry", exact: true }).click();
  await sheet.getByRole("button", { name: /^Show \d+/ }).click();
  const grid = page.locator("#content main ul").first();
  await expect(grid.getByRole("listitem").first()).toBeVisible();
  const shown = await grid.getByRole("listitem").allInnerTexts();
  expect(shown.some((t) => names.some((n) => t.includes(n)))).toBe(true);
});

test("Today shows only the combinations: flat lays with pins, no try-on or portrait", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await waitForLooks(page);
  const stage = page.getByRole("region", { name: "Look stage" });
  await expect(stage.getByRole("article", { name: "Safe look" }).locator('[data-look-view="lay"]')).toBeVisible();
  await expect(stage.locator('[data-look-view="render"]')).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Portrait", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /See it on me/ })).toHaveCount(0);
  await expect(page.getByText("Add a full-length front photo to see yourself here.")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the mirror check control is present", async ({ page }) => {
  await waitForLooks(page);
  const mirror = page.getByRole("region", { name: /Before you walk out/ });
  await expect(mirror).toBeVisible();
  await expect(mirror.getByRole("button", { name: "Take a photo" })).toBeVisible();
});
