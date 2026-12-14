import { expect, type Page, type TestInfo } from "@playwright/test";

export const DATA_DIR = ".e2e-data";
export const AUTH_DIR = `${DATA_DIR}/auth`;
export const PASSWORD = "correct-horse-battery";

export type ProjectName = "desktop" | "mobile";

/** Accounts created by global-setup. Each project gets its own users so runs never step on each other. */
export const ACCOUNTS = {
  /** Created through the real sign-up endpoint (the first account = owner). */
  owner: { email: "owner@atelier.test", name: "Ada Owner" },
  main: {
    desktop: { email: "owner@atelier.test", name: "Ada Owner" },
    mobile: { email: "mobile@atelier.test", name: "Mo Bile" },
  },
  /** Incomplete profile, never onboarded: login → /onboarding redirect, logout. */
  fresh: {
    desktop: { email: "fresh-desktop@atelier.test", name: "Fresh Desk" },
    mobile: { email: "fresh-mobile@atelier.test", name: "Fresh Mob" },
  },
  /** Walks the onboarding flow. */
  onboard: {
    desktop: { email: "onb-desktop@atelier.test", name: "Onna Desk" },
    mobile: { email: "onb-mobile@atelier.test", name: "Onna Mob" },
  },
} as const;

export const projectOf = (info: TestInfo): ProjectName => (info.project.name === "mobile" ? "mobile" : "desktop");

/** Outbound third-party hosts the browser must never reach in tests (they'd make runs flaky). */
const EXTERNAL = /open-meteo\.com|frankfurter|exchangerate|fonts\.g(oogle|static)apis\.com|unpkg\.com|jsdelivr|staticimgly/;

/**
 * Abort browser calls to third parties and deny geolocation so Today falls back deterministically
 * (no saved city → "Set location"). Server-side fetches can't be intercepted; tests assert graceful behaviour.
 */
export async function isolate(page: Page) {
  await page.route(EXTERNAL, (r) => r.abort());
  await page.context().clearPermissions();
}

/**
 * The routed page content. While a streamed Suspense boundary resolves, React briefly keeps a hidden copy of
 * the markup outside #content; scoping to #content keeps text lookups unambiguous.
 */
export const content = (page: Page) => page.locator("#content");

/** Sign in through the real login form. Returns once the redirect has landed. */
export async function signInViaUi(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in with password" }).click();
}

/** Wait until Today has three looks on screen. Returns the look progress strip's buttons (01 Safe, 02, 03). */
export async function waitForLooks(page: Page) {
  // Today (studio redesign): a ProgressStrip, one button per look, the current one aria-current="step".
  const tabs = page.getByRole("list", { name: "Looks" }).getByRole("button");
  await expect(tabs).toHaveCount(3, { timeout: 30_000 });
  await expect(page.getByText("Composing three looks…")).toHaveCount(0, { timeout: 30_000 });
  return tabs;
}

/** Item names (figcaptions) shown in one look article. */
export async function lookItemNames(page: Page, tier: "Safe" | "Elevated" | "Wildcard") {
  return page.getByRole("article", { name: `${tier} look` }).locator("figcaption").allInnerTexts();
}

/** All item names across the batch, as one stable fingerprint. */
export async function batchFingerprint(page: Page) {
  const parts: string[] = [];
  for (const t of ["Safe", "Elevated", "Wildcard"] as const) parts.push((await lookItemNames(page, t)).sort().join("+"));
  return parts.join(" | ");
}
