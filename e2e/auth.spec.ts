import { expect, test } from "./fixtures";
import { ACCOUNTS, PASSWORD, isolate, projectOf, signInViaUi } from "./helpers";

// Every test here starts signed out.
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ page }) => isolate(page));

test("unauthenticated page request redirects to /login", async ({ page }) => {
  await page.goto("/wardrobe");
  await expect(page).toHaveURL(/\/login\?next=%2Fwardrobe/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("once the owner exists, sign-up needs an invite code", async ({ page, request, baseURL }) => {
  await page.goto("/login?mode=signup");
  // The invite step, never the account form.
  await expect(page.getByRole("heading", { name: "Enter your invite code" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create account" })).toHaveCount(0);

  const r = await request.post("/api/auth/signup", {
    headers: { origin: new URL(baseURL!).origin },
    data: { email: "intruder@atelier.test", displayName: "Intruder", password: PASSWORD },
  });
  expect(r.status()).toBe(403);
  expect((await r.json()).error).toMatch(/invite code/i);
});

test("a cross-origin sign-in post is refused", async ({ request }) => {
  const r = await request.post("/api/auth/login", {
    headers: { origin: "https://evil.example" },
    data: { email: ACCOUNTS.owner.email, password: PASSWORD },
  });
  expect(r.status()).toBe(403);
});

test("wrong password is rejected", async ({ page }) => {
  await signInViaUi(page, ACCOUNTS.fresh[projectOf(test.info())].email, "definitely-wrong");
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveText("That email and password don't match.");
  await expect(page).toHaveURL(/\/login/);
});

test("login with an incomplete profile goes to onboarding, then logout", async ({ page }) => {
  await signInViaUi(page, ACCOUNTS.fresh[projectOf(test.info())].email);
  await expect(page).toHaveURL(/\/onboarding/);
  await expect(page.getByRole("button", { name: "Start setup" })).toBeVisible();

  // Sign out from Me → Session.
  await page.goto("/me#settings");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);

  // The session is gone: app pages bounce back to /login.
  await page.goto("/today");
  await expect(page).toHaveURL(/\/login/);
});

test("a completed profile lands on the requested page after login", async ({ page }) => {
  await page.goto("/plan");
  await expect(page).toHaveURL(/\/login\?next=%2Fplan/);
  await page.getByLabel("Email").fill(ACCOUNTS.main[projectOf(test.info())].email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in with password" }).click();
  await expect(page).toHaveURL(/\/plan$/);
});
