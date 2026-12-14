import { type ConsoleMessage, type Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { isolate, waitForLooks } from "./helpers";

/**
 * Visual smoke: a full-page screenshot of every main screen on each project (test-results/screens/,
 * attached to the HTML report), failing on any uncaught page error or console error that isn't allow-listed.
 */

/** Expected, harmless console errors. Each entry must say why it's benign. */
const ALLOWED: { why: string; test: (m: ConsoleMessage) => boolean }[] = [
  {
    why: "Today asks /api/weather for the home city; with no location set it is a deliberate 404 { needsLocation }",
    test: (m) => m.text().includes("status of 404") && m.location().url.includes("/api/weather"),
  },
];

function watch(page: Page) {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    if (ALLOWED.some((a) => a.test(m))) return;
    problems.push(`console.error: ${m.text()} @ ${m.location().url}`);
  });
  return problems;
}

type Screen = { name: string; path: string; ready: (page: Page) => Promise<void> };

const SCREENS: Screen[] = [
  { name: "today", path: "/today", ready: async (p) => void (await waitForLooks(p)) },
  { name: "wardrobe", path: "/wardrobe", ready: (p) => expect(p.getByRole("heading", { name: "Wardrobe", level: 1 })).toBeVisible() },
  { name: "add", path: "/add", ready: (p) => expect(p.getByRole("heading", { name: "Add a piece", level: 1 })).toBeVisible() },
  { name: "add-link", path: "/add?mode=link", ready: (p) => expect(p.getByLabel("Product link")).toBeVisible() },
  { name: "plan", path: "/plan", ready: (p) => expect(p.getByRole("heading", { name: "Plan", level: 1 })).toBeVisible() },
  { name: "shop", path: "/shop", ready: (p) => expect(p.getByRole("heading", { name: "Shop", level: 1 })).toBeVisible() },
  { name: "shop-insights", path: "/shop", ready: async (p) => {
    await p.getByRole("tab", { name: "Insights" }).click();
    await expect(p.getByRole("region", { name: "Wardrobe value" })).toBeVisible();
  } },
  { name: "me", path: "/me#settings", ready: (p) => expect(p.getByRole("region", { name: "AI providers" }).getByRole("heading", { name: "API keys" })).toBeVisible() },
];

for (const s of SCREENS) {
  test(`screen: ${s.name}`, async ({ page }, info) => {
    const problems = watch(page);
    await isolate(page);
    await page.goto(s.path);
    await s.ready(page);
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.waitForTimeout(400); // let the canvas paint and fonts settle
    const file = `test-results/screens/${info.project.name}-${s.name}.png`;
    await page.screenshot({ path: file, fullPage: true });
    await info.attach(`${info.project.name}-${s.name}`, { path: file, contentType: "image/png" });
    expect(problems, problems.join("\n")).toEqual([]);
  });
}

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test("screen: login", async ({ page }, info) => {
    const problems = watch(page);
    await isolate(page);
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    const file = `test-results/screens/${info.project.name}-login.png`;
    await page.screenshot({ path: file, fullPage: true });
    await info.attach(`${info.project.name}-login`, { path: file, contentType: "image/png" });
    expect(problems, problems.join("\n")).toEqual([]);
  });
});
