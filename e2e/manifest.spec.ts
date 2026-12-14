import { expect, test } from "./fixtures";

/**
 * The web app manifest must load even behind a cookie gate (the public site's ngrok "Visit Site" page): browsers
 * fetch manifests without cookies unless the link says use-credentials.
 */
test("the manifest link sends credentials and the manifest is valid", async ({ page, isMobile }) => {
  test.skip(isMobile, "one project is enough");
  await page.goto("/login");
  const links = page.locator('link[rel="manifest"]');
  await expect(links).toHaveCount(1);
  await expect(links).toHaveAttribute("href", "/manifest.webmanifest");
  await expect(links).toHaveAttribute("crossorigin", "use-credentials");

  const r = await page.request.get("/manifest.webmanifest");
  expect(r.ok()).toBe(true);
  expect(r.headers()["content-type"]).toContain("application/manifest+json");
  const m = await r.json();
  expect(m).toMatchObject({ name: "Atelier", start_url: "/today", display: "standalone" });
  expect(m.icons.length).toBeGreaterThan(0);
});
