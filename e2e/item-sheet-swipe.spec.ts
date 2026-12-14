import { expect, test } from "./fixtures";
import { content, isolate } from "./helpers";

test.use({ reducedMotion: "no-preference" });

/**
 * Regression: in the item sheet you couldn't swipe between pieces, and a sideways swipe panned the whole sheet
 * (the orbit ring's back products overflowed it), cutting off the title and buttons.
 */
test("swiping the clothes in the item sheet turns to another piece, and the sheet never pans sideways", async ({ page }) => {
  await isolate(page);
  await page.goto("/wardrobe");
  const rail = content(page).locator("ul[aria-label]:has(> li[data-active])").first();
  await expect(rail).toBeVisible();
  const first = rail.locator('[data-testid="wardrobe-item"]').first().getByRole("button");
  const name0 = (await first.getAttribute("aria-label"))!.split(",")[0];
  await first.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toHaveAccessibleName(name0);
  const ring = sheet.locator('[aria-roledescription="carousel"]');
  await expect(ring).toBeVisible();
  await page.waitForTimeout(600);

  // No sideways overflow in the sheet's scroll area.
  const overflow = await sheet.evaluate((d) => {
    const sc = [...d.querySelectorAll<HTMLElement>("div")].find((el) => getComputedStyle(el).overflowY === "auto");
    return sc ? { sw: sc.scrollWidth, cw: sc.clientWidth, ox: getComputedStyle(sc).overflowX } : null;
  });
  expect(overflow).not.toBeNull();
  expect(overflow!.ox).toBe("hidden");

  // Swipe left across the ring (a pointer drag): the sheet moves to another piece.
  const b = (await ring.boundingBox())!;
  const y = b.y + b.height * 0.55;
  await page.mouse.move(b.x + b.width * 0.75, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(b.x + b.width * (0.75 - 0.05 * i), y);
  await page.mouse.up();
  await expect(sheet).not.toHaveAccessibleName(name0);
  const nameOf = async () => (await sheet.ariaSnapshot()).split("\n")[0].replace(/^- dialog "|":?$/g, "");
  const afterSwipe = await nameOf();

  // ← / → from the keyboard step one piece each way.
  await ring.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(sheet).not.toHaveAccessibleName(afterSwipe);
  await page.keyboard.press("ArrowRight");
  await expect(sheet).toHaveAccessibleName(afterSwipe);

  // A vertical drag doesn't turn the ring.
  await page.waitForTimeout(500);
  await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.5 + 3, b.y + b.height * 0.8, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  await expect(sheet).toHaveAccessibleName(afterSwipe);
});
