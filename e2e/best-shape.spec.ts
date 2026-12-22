import sharp from "sharp";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { isolate } from "./helpers";

/**
 * "Your best shape": the button under the portrait on Me, the photos step (your own front, left, right and back
 * photos) and the sheet where your picture is the button. The suite has no Gemini key, so the first test walks the
 * real photo upload and the real no-key state. The others stub the portrait API (the image model is never called)
 * to walk every state: make, wipe, make another, errors.
 */

const png = (r: number, g: number, b: number) => sharp({ create: { width: 300, height: 400, channels: 3, background: { r, g, b } } }).png().toBuffer();
const KINDS = ["front", "left", "right", "back"] as const;

test.describe("your best shape", () => {
  test.beforeEach(async ({ page }) => {
    await isolate(page);
  });
  // The main account is shared with other specs: leave no best-shape photos behind.
  test.afterEach(async ({ page }) => {
    for (const k of KINDS) await page.request.delete(`/api/portrait/best-shape-photos?kind=${k}`);
  });

  const open = async (page: Page) => {
    await page.goto("/me");
    await page.getByRole("region", { name: "Avatar studio" }).getByRole("button", { name: "Your best shape" }).click();
    const sheet = page.getByRole("dialog", { name: "Your best shape" });
    await expect(sheet).toBeVisible();
    return sheet;
  };

  /** Stub the best-shape status, photo and render endpoints and the images they point at. */
  async function stub(page: Page, o: { status?: object; post?: (n: number) => { status: number; body: object } }) {
    const front = await png(200, 120, 60);
    const best = await png(60, 200, 120);
    await page.route("**/api/files/stub/**", (r) => r.fulfill({ contentType: "image/png", body: r.request().url().includes("front") ? front : best }));
    const usage = { used: 1, limit: 40, remaining: 39 };
    const photos = { front: "/api/files/stub/front.png", left: null, right: null, back: null };
    await page.route("**/api/portrait?mode=best-shape", (r) =>
      r.fulfill({ json: { hasPhoto: true, provider: "gemini", rendering: true, usage, photos, ratio: "3:4", bestUrl: null, ...o.status } }),
    );
    let n = 0;
    const posts: { mode?: string; regenerate?: boolean }[] = [];
    await page.route("**/api/portrait", async (r) => {
      if (r.request().method() !== "POST") return r.fallback();
      posts.push(r.request().postDataJSON());
      const { status, body } = (o.post ?? (() => ({ status: 500, body: {} })))(n++);
      await r.fulfill({ status, json: body });
    });
    return posts;
  }

  test("asks for your own front photo first, saves it, and with no Gemini key says what is needed", async ({ page }) => {
    const sheet = await open(page);
    const step = sheet.getByTestId("best-shape-photos");
    await expect(step).toBeVisible();
    await expect(step.getByText("· required")).toBeVisible();
    await expect(sheet.getByTestId("best-shape-continue")).toBeDisabled();
    await expect(step.getByText(/never shown to anyone else/)).toBeVisible();

    await step.getByLabel("Front photo file").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: await png(40, 120, 215) });
    await expect(step.getByRole("img", { name: "Your front photo" })).toBeVisible();
    await step.getByLabel("Left side photo file").setInputFiles({ name: "left.png", mimeType: "image/png", buffer: await png(90, 120, 200) });
    await expect(step.getByRole("img", { name: "Your left side photo" })).toBeVisible();
    await expect(sheet.getByTestId("best-shape-continue")).toBeEnabled();

    // The photos are really stored (separate from the avatar's photos).
    const stored = await (await page.request.get("/api/portrait/best-shape-photos")).json();
    expect(stored.photos.front).toContain("/best-shape/front-");
    expect(stored.photos.left).toContain("/best-shape/left-");
    expect(stored.photos.right).toBeNull();
    expect((await page.request.get(stored.photos.front)).ok()).toBe(true);
    const avatar = await (await page.request.get("/api/profile/photos")).json();
    expect(avatar.bodyPhotos.front).toBeUndefined();

    await sheet.getByTestId("best-shape-continue").click();
    await expect(sheet.getByText("This needs a Gemini key")).toBeVisible();
    await expect(sheet.getByText(/Using your front photo and 1 more/)).toBeVisible();
    await expect(sheet.getByTestId("best-shape-result")).toHaveCount(0);

    // Photos can be changed and removed.
    await sheet.getByRole("button", { name: "Change photos" }).click();
    await step.getByRole("button", { name: "Remove left side photo" }).click();
    await expect(step.getByRole("img", { name: "Your left side photo" })).toHaveCount(0);
    await step.getByRole("button", { name: "Remove front photo" }).click();
    await expect(sheet.getByTestId("best-shape-continue")).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });

  test("rejects a file that is not an image", async ({ page }) => {
    const sheet = await open(page);
    await sheet.getByLabel("Front photo file").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(sheet.getByRole("alert")).toContainText("isn't an image");
    await expect(sheet.getByTestId("best-shape-continue")).toBeDisabled();
  });

  test("tap your picture, then compare Now and Best shape, save it and make another", async ({ page }) => {
    const ok = (n: number) => ({ status: 200, body: { frontUrl: "/api/files/stub/front.png", bestUrl: `/api/files/stub/best${n}.png`, ratio: "3:4", cached: false, usage: { used: 2 + n, limit: 40, remaining: 38 - n } } });
    const posts = await stub(page, { post: ok });
    const sheet = await open(page);

    await expect(sheet.getByText("Same photo, same you. Only the build changes.")).toBeVisible();
    await expect(sheet.getByText("Using your front photo. Adding left, right and back photos makes it more accurate.")).toBeVisible();
    await sheet.getByRole("button", { name: "Show me my best shape" }).click();

    const result = sheet.getByTestId("best-shape-result");
    await expect(result).toBeVisible();
    await expect(result.getByRole("img", { name: "You at your best shape (AI illustration)" })).toBeVisible();
    await expect(result.getByRole("img", { name: "You now (your photo)" })).toBeVisible();
    await expect(result.getByRole("slider", { name: "Compare now and best shape" })).toBeAttached();
    await expect(sheet.getByText("isn't a prediction")).toBeVisible();
    await expect(sheet.getByRole("link", { name: "Save image" })).toHaveAttribute("href", "/api/files/stub/best0.png");
    expect(posts).toEqual([{ mode: "best-shape", regenerate: false }]);

    await sheet.getByRole("button", { name: "Make another" }).click();
    await expect(sheet.getByRole("link", { name: "Save image" })).toHaveAttribute("href", "/api/files/stub/best1.png");
    expect(posts[1]).toEqual({ mode: "best-shape", regenerate: true });
  });

  test("a cached best shape opens straight on the comparison", async ({ page }) => {
    await stub(page, { status: { bestUrl: "/api/files/stub/best-cached.png" } });
    const sheet = await open(page);
    await expect(sheet.getByTestId("best-shape-result")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Show me my best shape" })).toHaveCount(0);
  });

  test("shows plain errors, and offers Try again only when trying again can help", async ({ page }) => {
    await stub(page, {
      post: (n) => (n === 0 ? { status: 502, body: { error: "Gemini couldn't make this one. Try again.", code: "failed" } } : { status: 429, body: { error: "That's today's 40 renders. The counter resets at midnight.", code: "cap" } }),
    });
    const sheet = await open(page);
    await sheet.getByRole("button", { name: "Show me my best shape" }).click();
    await expect(sheet.getByRole("alert")).toContainText("Gemini couldn't make this one");
    await sheet.getByRole("button", { name: "Try again" }).click();
    await expect(sheet.getByRole("alert")).toContainText("today's 40 renders");
    await expect(sheet.getByRole("button", { name: "Try again" })).toHaveCount(0);
  });

  test("renders turned off: says how to turn them on and does not offer the button", async ({ page }) => {
    await stub(page, { status: { rendering: false } });
    const sheet = await open(page);
    await expect(sheet.getByText(/New renders are off/)).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Show me my best shape" })).toHaveCount(0);
  });
});
