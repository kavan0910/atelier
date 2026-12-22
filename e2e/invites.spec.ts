import path from "node:path";
import Database from "better-sqlite3";
import { expect, test } from "./fixtures";
import { DATA_DIR, PASSWORD, isolate } from "./helpers";

/** Invite-only sign-up: the owner makes a one-time code (Me → Friends), a friend can sign up only with it. */
test.beforeEach(async ({ page }) => isolate(page));

test("the owner invites a friend with a one-time code; wrong, used and expired codes are refused", async ({ page, browser, baseURL, isMobile }) => {
  test.skip(isMobile, "the desktop project is signed in as the owner");
  const origin = new URL(baseURL!).origin;
  const makeCode = async () => {
    const shown = page.getByTestId("invite-code");
    const before = (await shown.count()) ? await shown.textContent() : null;
    await page.getByRole("button", { name: /Make (an invite|another) code/ }).click();
    await expect(shown).toHaveText(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    if (before) await expect(shown).not.toHaveText(before);
    return (await shown.textContent())!;
  };

  await page.goto("/me#friends");
  await expect(page.getByRole("tab", { name: "Friends" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("radiogroup", { name: "Code works for" }).getByRole("radio", { name: "5 min", exact: true }).click();
  const code = await makeCode();
  await expect(page.getByText(/Works for [45]:\d\d more/)).toBeVisible();

  // A friend, signed out, in their own browser.
  const friendCtx = await browser.newContext({ storageState: { cookies: [], origins: [] }, baseURL });
  const friend = await friendCtx.newPage();
  await friend.goto("/login");
  await friend.getByRole("button", { name: "Create an account" }).click();
  await expect(friend.getByRole("heading", { name: "Enter your invite code" })).toBeVisible();
  // Wrong code: refused, no account form.
  await friend.getByLabel("Invite code").fill("ABCD-EFGH");
  await friend.getByRole("button", { name: "Check code" }).click();
  await expect(friend.getByRole("alert").filter({ hasText: "isn't valid" })).toBeVisible();
  await expect(friend.getByLabel("Your name")).toHaveCount(0);
  // The right code (typed in lower case, without the dash) opens the account form.
  await friend.getByLabel("Invite code").fill(code.toLowerCase().replace("-", ""));
  await friend.getByRole("button", { name: "Check code" }).click();
  await expect(friend.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await friend.getByLabel("Your name").fill("Fran Friend");
  await friend.getByLabel("Email").fill("fran@atelier.test");
  await friend.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await friend.getByLabel("Confirm password").fill(PASSWORD);
  await friend.getByRole("button", { name: "Create account" }).click();
  await friend.getByRole("button", { name: "Not now" }).click({ timeout: 5000 }).catch(() => {}); // passkey offer, where supported
  await expect(friend).toHaveURL(/\/onboarding/);
  await friendCtx.close();

  // The owner sees the code used and the friend in People.
  await page.reload();
  await expect(page.getByText("Used by Fran Friend.").or(page.getByText("used by Fran Friend"))).toBeVisible();
  await expect(page.getByText("fran@atelier.test")).toBeVisible();

  // The same code can't make a second account.
  const api = await browser.newContext({ storageState: { cookies: [], origins: [] }, baseURL, extraHTTPHeaders: { origin } });
  const again = await api.request.post("/api/auth/invite", { data: { code } });
  expect(again.status()).toBe(400);
  expect((await again.json()).reason).toBe("used");

  // An expired code is refused.
  await page.goto("/me#friends");
  const old = await makeCode();
  const db = new Database(path.join(DATA_DIR, "atelier.db"));
  db.prepare("UPDATE invite_codes SET expires_at = ? WHERE hint = ? AND used_at IS NULL").run(Date.now() - 1000, old.slice(-2));
  db.close();
  const expired = await api.request.post("/api/auth/invite", { data: { code: old } });
  expect((await expired.json()).reason).toBe("expired");
  const signup = await api.request.post("/api/auth/signup", { data: { email: "late@atelier.test", displayName: "Late", password: PASSWORD } });
  expect(signup.status()).toBe(403);

  // A revoked code is refused.
  const third = await makeCode();
  await page.getByRole("button", { name: "Revoke" }).first().click();
  await expect(page.getByText("Revoked.")).toBeVisible();
  expect((await (await api.request.post("/api/auth/invite", { data: { code: third } })).json()).reason).toBe("invalid");
  await api.close();

  // The owner removes the friend: their account and data go, and they can no longer sign in.
  await page.getByRole("button", { name: "Remove Fran Friend", exact: true }).click();
  await page.getByRole("button", { name: "Remove Fran Friend and all their data" }).click();
  await expect(page.getByText("fran@atelier.test")).toHaveCount(0);
  const gone = await browser.newContext({ storageState: { cookies: [], origins: [] }, baseURL, extraHTTPHeaders: { origin } });
  const login = await gone.request.post("/api/auth/login", { data: { email: "fran@atelier.test", password: PASSWORD } });
  expect(login.status()).toBe(401);
  await gone.close();
  // The owner can't remove themselves.
  await expect(page.getByRole("button", { name: /^Remove Ada Owner/ })).toHaveCount(0);
});

test("only the owner can make invite codes", async ({ page, request, baseURL, isMobile }) => {
  test.skip(!isMobile, "the mobile project is signed in as a second, non-owner account");
  await page.goto("/me");
  await expect(page.getByRole("tab", { name: "Settings" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Friends" })).toHaveCount(0);
  const headers = { origin: new URL(baseURL!).origin };
  expect((await page.request.post("/api/invites", { headers, data: { minutes: 5 } })).status()).toBe(403);
  expect((await page.request.get("/api/invites")).status()).toBe(403);
  expect((await page.request.delete("/api/members/anyone", { headers })).status()).toBe(403);
  void request;
});

test("a temporary login works straight away and stops working when it expires", async ({ page, browser, baseURL, isMobile }) => {
  test.skip(isMobile, "the desktop project is signed in as the owner");
  const origin = new URL(baseURL!).origin;
  await page.goto("/me#friends");
  await expect(page.getByRole("radiogroup", { name: "Login works for" }).getByRole("radio", { name: "24 hours" })).toHaveAttribute("aria-checked", "true");
  await page.getByLabel("Who it's for (optional)").fill("Tara Temp");
  await page.getByRole("button", { name: "Make a temporary login" }).click();
  const username = (await page.getByTestId("temp-username").textContent())!;
  const password = (await page.getByTestId("temp-password").textContent())!;
  expect(username).toMatch(/^guest-[a-z2-9]{6}@atelier\.guest$/);
  expect(password).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  await expect(page.getByText(/Expires in 2[34] h/)).toBeVisible();
  await expect(page.getByText(/temporary, 2[34] h left/)).toBeVisible();

  // The guest signs in with it through the normal sign-in form.
  const guestCtx = await browser.newContext({ storageState: { cookies: [], origins: [] }, baseURL });
  const guest = await guestCtx.newPage();
  await guest.goto("/login");
  await guest.getByLabel("Email").fill(username);
  await guest.getByLabel("Password").fill(password);
  await guest.getByRole("button", { name: "Sign in with password" }).click();
  await expect(guest).toHaveURL(/\/onboarding/);

  // It expires: the open session stops working at once, sign-in is refused, and the account is deleted.
  const db = new Database(path.join(DATA_DIR, "atelier.db"));
  db.prepare("UPDATE temp_accounts SET expires_at = ? WHERE user_id = (SELECT id FROM users WHERE email = ?)").run(Date.now() - 1000, username);
  db.close();
  await guest.goto("/wardrobe");
  await expect(guest).toHaveURL(/\/login/);
  const again = await guestCtx.request.post("/api/auth/login", { headers: { origin }, data: { email: username, password } });
  expect(again.status()).toBe(401);
  await guestCtx.close();
  // The friends panel loads through GET /api/invites, which sweeps expired temporary accounts: wait for it, or the checks below race it.
  const members = page.waitForResponse((r) => r.url().endsWith("/api/invites") && r.request().method() === "GET");
  await page.reload();
  expect((await members).ok()).toBe(true);
  await expect(page.getByText(username)).toHaveCount(0);
  const check = new Database(path.join(DATA_DIR, "atelier.db"));
  expect(check.prepare("SELECT count(*) AS n FROM users WHERE email = ?").get(username)).toEqual({ n: 0 });
  check.close();
});
