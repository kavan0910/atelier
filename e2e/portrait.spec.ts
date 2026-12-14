import sharp from "sharp";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { isolate } from "./helpers";

/**
 * The portrait viewer's zoom, fitting mode and "Edit your avatar". The lab (/dev/stage) drives the viewer with
 * demo frames, so zoom works without a Gemini key. The suite runs with reduced motion, so zoom and turns settle
 * at once.
 */

const mirror = (page: Page) => page.locator('[data-portrait-variant="inline"] [role="slider"]').first();

test.describe("portrait lab: zoom and fitting mode", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/dev/stage");
    await expect(mirror(page)).toHaveAttribute("data-portrait-angle", "front");
  });

  test("zoom buttons and keys zoom in, out and reset", async ({ page }) => {
    const m = mirror(page);
    const level = page.getByTestId("portrait-zoom-level").first();
    // Narrow mirrors hide the zoom buttons; the keyboard always works.
    if (await level.isVisible()) {
      await page.getByRole("button", { name: "Zoom in" }).first().click();
      await expect(m).toHaveAttribute("data-portrait-zoomed", "true");
      await expect(level).toHaveText("1.6x");
      await page.getByRole("button", { name: "Zoom out" }).first().click();
      await expect(m).toHaveAttribute("data-portrait-zoomed", "false");
      await expect(level).toHaveText("1x");
    }
    await m.focus();
    await page.keyboard.press("+");
    await expect(m).toHaveAttribute("data-portrait-zoomed", "true");
    // Turning while zoomed keeps the zoom.
    await page.keyboard.press("ArrowLeft");
    await expect(m).toHaveAttribute("data-portrait-angle", "three-quarter-left");
    await expect(m).toHaveAttribute("data-portrait-zoomed", "true");
    await page.keyboard.press("0");
    await expect(m).toHaveAttribute("data-portrait-zoomed", "false");
  });

  test("double-click zooms in at that point and back out", async ({ page }) => {
    const m = mirror(page);
    const box = (await m.boundingBox())!;
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height * 0.3);
    await expect(m).toHaveAttribute("data-portrait-zoomed", "true");
    const transform = await page.locator("[data-portrait-zoom]").first().evaluate((el) => (el as HTMLElement).style.transform);
    expect(transform).toContain("scale(2.5)");
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height * 0.3);
    await expect(m).toHaveAttribute("data-portrait-zoomed", "false");
  });

  test("fitting mode opens full screen, keeps focus inside and closes with Esc", async ({ page }) => {
    await page.getByRole("button", { name: "Full screen" }).click();
    const dialog = page.getByRole("dialog", { name: "Fitting mode" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("slider")).toBeFocused();
    // The angle strip turns the portrait.
    await dialog.getByRole("navigation", { name: "Angles" }).getByRole("button", { name: "Back" }).click();
    await expect(dialog.getByRole("slider")).toHaveAttribute("data-portrait-angle", "back");
    // Zoom works in here too.
    await dialog.getByRole("button", { name: "Zoom in" }).click();
    await expect(dialog.getByRole("slider")).toHaveAttribute("data-portrait-zoomed", "true");
    // Tab cycles inside the dialog.
    for (let i = 0; i < 15; i++) await page.keyboard.press("Tab");
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-portrait-fullscreen]")).toHaveCount(0);
    // Back on the page, facing the way it was left.
    await expect(mirror(page)).toHaveAttribute("data-portrait-angle", "back");
    await expect(page.getByRole("button", { name: "Full screen" })).toBeFocused();
  });

  test("turn around steps one angle with reduced motion", async ({ page }) => {
    await page.getByRole("button", { name: "Turn one angle" }).first().click();
    await expect(mirror(page)).toHaveAttribute("data-portrait-angle", "three-quarter-left");
  });
});

const photo = (hue: number) =>
  sharp({ create: { width: 300, height: 400, channels: 3, background: { r: hue, g: 120, b: 255 - hue } } })
    .png()
    .toBuffer();

test.describe("edit your avatar", () => {
  test.beforeEach(async ({ page }) => {
    await isolate(page);
  });
  // These tests share the main account with today.spec, which expects no body photo: leave none behind.
  test.afterEach(async ({ page }) => {
    const res = await page.request.delete("/api/profile/photos?kind=front");
    expect(res.ok()).toBe(true);
  });

  test("replace the front photo, see the no-key message, then go back to the previous photo", async ({ page }) => {
    // Start with a front photo (no Gemini key in the suite: the mirror shows the photo itself).
    const up = await page.request.post("/api/profile/photos", {
      multipart: { kind: "front", file: { name: "front.png", mimeType: "image/png", buffer: await photo(40) } },
    });
    expect(up.ok()).toBe(true);
    const original = (await up.json()).profile.bodyPhotos.front as string;

    await page.goto("/me");
    const studio = page.getByRole("region", { name: "Avatar studio" });
    await expect(studio.locator('[data-portrait="photo"]')).toBeVisible();
    await studio.getByRole("button", { name: "Edit avatar" }).click();

    const sheet = page.getByRole("dialog", { name: "Edit your avatar" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("img", { name: "Your front photo" })).toBeVisible();
    const rebuild = sheet.getByRole("button", { name: "Rebuild my avatar" });
    await expect(rebuild).toBeDisabled();

    await sheet.getByLabel("Front photo file").setInputFiles({ name: "new-front.png", mimeType: "image/png", buffer: await photo(200) });
    await expect(sheet.getByRole("img", { name: "New front photo" })).toBeVisible();
    await rebuild.click();

    await expect(sheet.getByTestId("edit-avatar-no-key")).toContainText("needs a Gemini key");
    const mid = await (await page.request.get("/api/profile/photos")).json();
    expect(mid.bodyPhotos.front).not.toBe(original);
    expect(mid.previous.front).toBe(original);

    await sheet.getByRole("button", { name: "Go back to previous" }).click();
    await expect(sheet).toBeHidden();
    const after = await (await page.request.get("/api/profile/photos")).json();
    expect(after.bodyPhotos.front).toBe(original);
    expect(after.previous).toBeNull();
    // The original file is still served.
    const file = await page.request.get(`/api/files/${original}`);
    expect(file.ok()).toBe(true);
  });

  test("keep new photos removes the old file", async ({ page }) => {
    const up = await page.request.post("/api/profile/photos", {
      multipart: { kind: "front", file: { name: "front.png", mimeType: "image/png", buffer: await photo(60) } },
    });
    const original = (await up.json()).profile.bodyPhotos.front as string;
    await page.goto("/me");
    await page.getByRole("region", { name: "Avatar studio" }).getByRole("button", { name: "Edit avatar" }).click();
    const sheet = page.getByRole("dialog", { name: "Edit your avatar" });
    await sheet.getByLabel("Front photo file").setInputFiles({ name: "next.png", mimeType: "image/png", buffer: await photo(220) });
    await sheet.getByRole("button", { name: "Rebuild my avatar" }).click();
    await sheet.getByRole("button", { name: "Keep new photos" }).click();
    await expect(sheet).toBeHidden();
    const after = await (await page.request.get("/api/profile/photos")).json();
    expect(after.bodyPhotos.front).not.toBe(original);
    expect(after.previous).toBeNull();
    expect((await page.request.get(`/api/files/${original}`)).status()).toBe(404);
  });
});
