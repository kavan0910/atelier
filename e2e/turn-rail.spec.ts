import { expect, test } from "./fixtures";
import { content, isolate } from "./helpers";

/** The wardrobe rail: pieces hang edge-on and the one you point at (or walk to with ←/→) turns to face you. */
// The suite runs with reduced motion (where the rail is the plain, all-front HangerRail); this spec needs motion.
test.use({ reducedMotion: "no-preference" });
test("the rail turns the hovered piece to the front and names it; arrow keys walk the rail", async ({ page, isMobile }) => {
  test.skip(isMobile, "hover and arrow keys are desktop interactions; touch uses centre-of-rail and tap");
  await isolate(page);
  await page.goto("/wardrobe");
  const rail = content(page).locator("ul[aria-label]:has(> li[data-active])").first(); // a turning rail (not the "In the wash" hook)
  await expect(rail).toBeVisible();
  const items = rail.locator('[data-testid="wardrobe-item"]');
  const n = await items.count();
  test.skip(n < 3, "needs a rail with a few pieces");

  // At rest the first piece faces front.
  await expect(items.nth(0)).toHaveAttribute("data-active", "true");
  await expect(items.nth(1)).not.toHaveAttribute("data-active", "true");

  // Hover turns another piece to the front, makes it wider than its neighbours, and the label follows it.
  await items.nth(2).hover();
  await expect(items.nth(2)).toHaveAttribute("data-active", "true");
  await expect(items.nth(0)).not.toHaveAttribute("data-active", "true");
  const face = (i: number) => items.nth(i).locator("button > span").first();
  await expect.poll(async () => ((await face(2).boundingBox())?.width ?? 0) > ((await face(1).boundingBox())?.width ?? 0) * 1.8).toBe(true);
  const name = (await items.nth(2).getByRole("button").getAttribute("aria-label"))!.split(",")[0];
  await expect(rail.locator("xpath=..").getByText(`03 / ${String(n).padStart(2, "0")}`)).toBeVisible();
  await expect(rail.locator("xpath=..").getByText(name, { exact: true })).toBeVisible();

  // Keyboard: ← moves the front piece back one.
  await page.mouse.move(0, 0);
  await rail.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(items.nth(1)).toHaveAttribute("data-active", "true");
});

test("a tap opens the piece, and nothing from the rails paints over the open sheet", async ({ page }) => {
  await isolate(page);
  await page.goto("/wardrobe");
  const rail = content(page).locator("ul[aria-label]:has(> li[data-active])").first();
  await expect(rail).toBeVisible();
  const items = rail.locator('[data-testid="wardrobe-item"]');
  test.skip((await items.count()) < 2, "needs a rail with a few pieces");
  const target = items.nth(1).getByRole("button");
  const name = (await target.getAttribute("aria-label"))!.split(",")[0];
  await target.click();
  const sheet = page.getByRole("dialog", { name });
  await expect(sheet).toBeVisible();
  await page.waitForTimeout(700); // let the sheet finish sliding in
  // Regression: the rail's overlap z-indexes leaked out and turned garments and the rod covered the sheet.
  const leaks = await sheet.evaluate((dlg) => {
    const r = dlg.getBoundingClientRect();
    const out: string[] = [];
    for (let y = r.top + 10; y < Math.min(r.bottom, innerHeight) - 10; y += 40) {
      for (let x = r.left + 10; x < Math.min(r.right, innerWidth) - 10; x += 40) {
        const el = document.elementFromPoint(x, y);
        if (el && !dlg.contains(el) && el.closest('[data-testid="wardrobe-item"], ul[aria-label]')) out.push(`${Math.round(x)},${Math.round(y)}`);
      }
    }
    return out;
  });
  expect(leaks).toEqual([]);
});

test("each kind of product sits on its own display: shoes on a rack, watches in a case, bags in cubbies, accessories on a pegboard", async ({ page }) => {
  await isolate(page);
  await page.goto("/wardrobe");
  const main = content(page);
  // Clothes still hang on the turning rail; the rest are not on a rail.
  await expect(main.locator("ul[aria-label]:has(> li[data-active])").first()).toBeVisible();
  for (const name of ["Footwear", "Watches", "Bags", "Accessories"]) {
    const list = main.getByRole("list", { name, exact: true });
    await expect(list).toBeVisible();
    await expect(list.locator("li[data-active]")).toHaveCount(0);
    expect(await list.locator('[data-testid="wardrobe-item"]').count()).toBeGreaterThan(0);
  }
  // The shoe rack scrolls down one pair at a time: exactly one pair in view, and the arrow steps to the next.
  const rack = main.getByRole("list", { name: "Footwear", exact: true });
  const shoes = rack.locator("xpath=ancestor::section[1]");
  await expect(shoes.getByText(/^01 \/ \d\d$/)).toBeVisible();
  const inView = () => rack.evaluate((el) => { const b = el.getBoundingClientRect(); return [...el.querySelectorAll('[data-testid="wardrobe-item"]')].filter((li) => { const q = li.getBoundingClientRect(); return q.top >= b.top - 1 && q.bottom <= b.bottom + 1; }).length; });
  await page.waitForTimeout(900); // the pieces settle in once (a short drop) on first paint
  expect(await inView()).toBe(1);
  await shoes.getByRole("button", { name: "Next in Footwear" }).click();
  await expect(shoes.getByText(/^02 \/ \d\d$/)).toBeVisible();
  await expect.poll(inView).toBe(1);
  // A tap on a watch opens it.
  const watch = main.getByRole("list", { name: "Watches", exact: true }).getByRole("button").first();
  const name = (await watch.locator("span.line-clamp-2").innerText()).trim();
  await watch.click();
  await expect(page.getByRole("dialog", { name })).toBeVisible();
});
