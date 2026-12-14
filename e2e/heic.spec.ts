import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { expect, test } from "./fixtures";
import { content, isolate } from "./helpers";

/**
 * iPhone photos (HEIC). Chrome can't decode HEIC, so this exercises the real conversion path end to end:
 * the auth-gated /api/images/heic endpoint, the upload route's server-side conversion, and the Bulk picker
 * showing a preview for a .heic file. Needs macOS `sips` to make a real HEIC; skipped elsewhere.
 */
const hasSips =
  process.platform === "darwin" &&
  (() => {
    try {
      execFileSync("sips", ["--help"], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  })();

test.describe("HEIC photos", () => {
  test.skip(!hasSips, "needs macOS sips to encode a real HEIC");

  let dir = "";
  let heicPath = "";

  test.beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "atelier-e2e-heic-"));
    const png = path.join(dir, "shirt.png");
    await sharp({ create: { width: 640, height: 800, channels: 3, background: "#2f5d8a" } }).png().toFile(png);
    heicPath = path.join(dir, "IMG_0001.HEIC");
    execFileSync("sips", ["-s", "format", "heic", png, "--out", heicPath], { stdio: "ignore" });
  });

  test.afterAll(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  const heicFile = () => ({ name: "IMG_0001.HEIC", mimeType: "image/heic", buffer: fs.readFileSync(heicPath) });

  test("conversion endpoint turns HEIC into JPEG and refuses anonymous callers", async ({ page, playwright, baseURL }) => {
    const res = await page.request.post("/api/images/heic", { multipart: { file: heicFile() } });
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("image/jpeg");
    const meta = await sharp(await res.body()).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 640, 800]);

    // Explicit empty state: otherwise the project's signed-in storageState is inherited.
    const anon = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
    // Signed out: requireUser() redirects to /login instead of converting anything.
    const denied = await anon.post("/api/images/heic", { multipart: { file: heicFile() }, maxRedirects: 0 });
    expect([303, 307, 308]).toContain(denied.status());
    expect(denied.headers()["location"]).toContain("/login");
    expect(denied.headers()["content-type"] ?? "").not.toContain("image/");
    await anon.dispose();
  });

  test("upload route accepts a raw HEIC and stores it as a readable image", async ({ page }) => {
    const res = await page.request.post("/api/ingest/photo", { multipart: { original: heicFile() } });
    expect(res.status()).toBe(201);
    const { item } = (await res.json()) as { item: { id: string; originalImage: string } };
    expect(item.originalImage).toMatch(/\.webp$/);
    const img = await page.request.get(`/api/files/${item.originalImage}`);
    expect(img.status()).toBe(200);
    expect((await sharp(await img.body()).metadata()).format).toBe("webp");
  });

  test("Bulk picker previews a .heic file in Chrome", async ({ page }) => {
    await isolate(page);
    await page.goto("/add");
    await page.getByRole("navigation", { name: "Ways to add" }).getByRole("button", { name: "Bulk", exact: true }).click();
    await content(page).locator('input[type="file"][multiple]').setInputFiles(heicFile());
    const preview = content(page).locator('img[src^="blob:"]').first();
    await expect(preview).toBeVisible();
    // naturalWidth > 0 means the browser actually decoded it (i.e. it was converted to JPEG first).
    await expect.poll(() => preview.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  });
});
