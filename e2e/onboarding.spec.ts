import { expect, test } from "./fixtures";
import { ACCOUNTS, isolate, projectOf, signInViaUi } from "./helpers";

test.use({ storageState: { cookies: [], origins: [] } });

test("walk the six onboarding steps and land on Today", async ({ page }) => {
  await isolate(page);
  await signInViaUi(page, ACCOUNTS.onboard[projectOf(test.info())].email);
  await expect(page).toHaveURL(/\/onboarding/);

  // 1 · Welcome
  await page.getByRole("button", { name: "Start setup" }).click();

  // 2 · Measurements (autosaved)
  await expect(page.getByRole("heading", { name: "Measurements", level: 1 })).toBeVisible();
  await page.getByLabel("Height", { exact: true }).fill("172");
  await page.getByLabel("Waist", { exact: true }).fill("80");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();

  // 3 · Photos — skipped
  await expect(page.getByRole("heading", { name: "Photos and appearance", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Skip", exact: true }).click();

  // 4 · Style quiz: a few swipes (buttons + keyboard), then finish early
  await expect(page.getByRole("heading", { name: "Style quiz", level: 1 })).toBeVisible();
  const counter = page.getByText(/^Look \d+ \/ \d+$/);
  await expect(counter).toHaveText(/^Look 1 \//);
  const card = page.locator('[aria-roledescription="swipe card"]');
  const answer = async (how: () => Promise<void>, n: number) => {
    await expect(card).toHaveAttribute("style", /translate\(0px, 0px\) rotate\(0deg\)/); // settled
    await how();
    await expect(counter).toHaveText(new RegExp(`^Look ${n + 1} /`));
  };
  // A real drag-swipe right (love) and left (pass) on the card…
  const swipe = (dx: number) => async () => {
    await card.scrollIntoViewIfNeeded();
    const b = (await card.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(b.x + b.width / 2 + (dx * i) / 8, b.y + b.height / 2);
    await page.mouse.up();
  };
  await answer(swipe(200), 1);
  await answer(swipe(-200), 2);
  // …the buttons…
  await answer(() => page.getByRole("button", { name: "Love it" }).click(), 3);
  await answer(() => page.getByRole("button", { name: "Not for me" }).click(), 4);
  // …and the keyboard.
  await answer(() => page.keyboard.press("ArrowRight"), 5);
  await answer(() => page.keyboard.press("ArrowLeft"), 6);
  await page.getByRole("button", { name: "Finish with 6 answers" }).click();
  await expect(page.getByText("Your starting point")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();

  // 5 · Bulk add — later
  await expect(page.getByRole("heading", { name: "Add your clothes", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Later" }).click();

  // 6 · First looks
  await expect(page.getByRole("heading", { name: "Your first looks", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "See today’s looks" }).click();
  await expect(page).toHaveURL(/\/today$/);

  const { profile } = await (await page.request.get("/api/profile")).json();
  expect(profile.onboardingStep).toBe(6);
  expect(profile.measurements).toMatchObject({ heightCm: 172, waistCm: 80 });
  expect(profile.styleQuiz).toHaveLength(6);

  // Completed onboarding is not shown again on the next sign-in.
  await page.goto("/today");
  await expect(page).toHaveURL(/\/today$/);
});
