import sharp from "sharp";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { isolate } from "./helpers";

/**
 * "Try hairstyles": the button under the portrait on Me, adding a face photo, the zoom into face and hair, and the
 * style picker. The suite has no Gemini key and no face in a flat-colour test photo, so the first test walks the real
 * upload, the real fallback crop (top of the photo) and the real no-key state. The others stub the render API (the
 * image model is never called) to walk the style picker: try, compare, save, make another, errors.
 */

const png = (r: number, g: number, b: number) => sharp({ create: { width: 600, height: 800, channels: 3, background: { r, g, b } } }).png().toBuffer();

test.describe("try hairstyles", () => {
  test.beforeEach(async ({ page }) => {
    await isolate(page);
  });
  // The main account is shared with other specs: leave no face photo or hair crop behind.
  test.afterEach(async ({ page }) => {
    await page.request.delete("/api/portrait/hair-source");
    const photos = await (await page.request.get("/api/profile")).json().catch(() => null);
    for (const p of photos?.profile?.facePhotos ?? []) await page.request.delete(`/api/profile/photos?path=${encodeURIComponent(p)}`);
  });

  const open = async (page: Page) => {
    await page.goto("/me");
    await page.getByRole("region", { name: "Avatar studio" }).getByRole("button", { name: "Try hairstyles" }).click();
    const sheet = page.getByRole("dialog", { name: "Try a hairstyle" });
    await expect(sheet).toBeVisible();
    return sheet;
  };

  const ready = (over: object = {}) => ({
    hasSource: true,
    provider: "gemini",
    rendering: true,
    usage: { used: 1, limit: 40, remaining: 39 },
    sourceUrl: "/api/files/stub/crop.png",
    results: {},
    candidate: null,
    frame: "masculine",
    hairStyle: "short",
    ...over,
  });

  async function stub(page: Page, o: { status?: object; post?: (n: number, styleId: string) => { status: number; body: object } }) {
    const crop = await png(200, 120, 60);
    const done = await png(60, 200, 120);
    await page.route("**/api/files/stub/**", (r) => r.fulfill({ contentType: "image/png", body: r.request().url().includes("crop") ? crop : done }));
    await page.route("**/api/portrait?mode=hair", (r) => r.fulfill({ json: ready(o.status) }));
    let n = 0;
    const posts: { mode?: string; styleId?: string; regenerate?: boolean }[] = [];
    await page.route("**/api/portrait", async (r) => {
      if (r.request().method() !== "POST") return r.fallback();
      const b = r.request().postDataJSON();
      posts.push(b);
      const { status, body } = (o.post ?? (() => ({ status: 500, body: {} })))(n++, b.styleId);
      await r.fulfill({ status, json: body });
    });
    return posts;
  }

  const okPost = (n: number, styleId: string) => ({
    status: 200,
    body: { sourceUrl: "/api/files/stub/crop.png", imageUrl: `/api/files/stub/${styleId}-${n}.png`, styleId, cached: false, usage: { used: 2 + n, limit: 40, remaining: 38 - n } },
  });

  test("asks for a face photo, zooms in and crops it, and with no Gemini key says what is needed", async ({ page }) => {
    const sheet = await open(page);
    const pick = sheet.getByTestId("hair-pick");
    await expect(pick).toBeVisible();
    await expect(pick.getByText(/Only a crop of your head and hair is sent to Gemini/)).toBeVisible();

    await pick.getByLabel("Face photo file").setInputFiles({ name: "face.png", mimeType: "image/png", buffer: await png(40, 120, 215) });
    // The photo is framed (no face in a flat colour: the top of the photo is used) and cropped on the server.
    await expect(sheet.getByTestId("hair-ready")).toBeVisible({ timeout: 40_000 });
    // The photo is kept for hairstyles only: your avatar's face and body photos are not touched (they feed the portrait).
    const profile = (await (await page.request.get("/api/profile")).json()).profile;
    expect(profile.facePhotos).toEqual([]);
    expect(profile.bodyPhotos.front).toBeUndefined();
    const status = await (await page.request.get("/api/portrait?mode=hair")).json();
    expect(status.hasSource).toBe(true);
    expect(status.sourceUrl).toContain("/hair/source-");
    const crop = await page.request.get(status.sourceUrl);
    expect(crop.ok()).toBe(true);
    const meta = await sharp(await crop.body()).metadata();
    expect(meta.width! / meta.height!).toBeCloseTo(0.8, 1);

    // Men's styles come first for a masculine frame (the main test account's frame may differ: all are reachable).
    await sheet.getByRole("button", { name: "All" }).click();
    await sheet.getByTestId("hair-style-quiff").click();
    await expect(sheet.getByText("This needs a Gemini key")).toBeVisible();
    await expect(sheet.getByTestId("hair-result")).toHaveCount(0);

    // Delete takes the crop away.
    await sheet.getByRole("button", { name: "Delete my hair photo" }).click();
    await expect(sheet).toBeHidden();
    expect((await (await page.request.get("/api/portrait?mode=hair")).json()).hasSource).toBe(false);
  });

  test("a different photo replaces the crop instead of being ignored, and Back keeps the old one", async ({ page }) => {
    const sheet = await open(page);
    await sheet.getByLabel("Face photo file").setInputFiles({ name: "one.png", mimeType: "image/png", buffer: await png(40, 120, 215) });
    await expect(sheet.getByTestId("hair-ready")).toBeVisible({ timeout: 40_000 });
    const first = (await (await page.request.get("/api/portrait?mode=hair")).json()).sourceUrl as string;

    // Back out of "Use a different photo": the old crop stays.
    await sheet.getByRole("button", { name: "Use a different photo" }).click();
    await expect(sheet.getByTestId("hair-pick")).toBeVisible();
    await sheet.getByRole("button", { name: "Back to my styles" }).click();
    await expect(sheet.getByTestId("hair-ready")).toBeVisible();
    expect((await (await page.request.get("/api/portrait?mode=hair")).json()).sourceUrl).toBe(first);

    // A new photo goes straight to framing and replaces the crop.
    await sheet.getByRole("button", { name: "Use a different photo" }).click();
    await sheet.getByLabel("Face photo file").setInputFiles({ name: "two.png", mimeType: "image/png", buffer: await png(220, 80, 90) });
    await expect(sheet.getByTestId("hair-ready")).toBeVisible({ timeout: 40_000 });
    const second = (await (await page.request.get("/api/portrait?mode=hair")).json()).sourceUrl as string;
    expect(second).not.toBe(first);
    expect((await page.request.get(first)).ok()).toBe(false); // the old crop's file is gone
    await expect(sheet.getByRole("img", { name: "You now (close-up)" })).toHaveAttribute("src", second);
    // Still nothing added to the avatar's photos.
    expect((await (await page.request.get("/api/profile")).json()).profile.facePhotos).toEqual([]);
  });

  test("rejects a file that is not an image", async ({ page }) => {
    const sheet = await open(page);
    await sheet.getByLabel("Face photo file").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(sheet.getByRole("alert")).toContainText("isn't an image");
  });

  test("tap a style to see yourself in it, tap more to compare, save and make another", async ({ page }) => {
    const posts = await stub(page, { post: okPost });
    const sheet = await open(page);
    await expect(sheet.getByTestId("hair-ready")).toBeVisible();
    await expect(sheet.getByText("Tap a style to see yourself in it.")).toBeVisible();
    // A masculine frame lists the men's styles first.
    await expect(sheet.getByTestId("hair-style-quiff")).toBeVisible();
    await expect(sheet.getByTestId("hair-style-bob")).toHaveCount(0);

    await sheet.getByTestId("hair-style-quiff").click();
    const result = sheet.getByTestId("hair-result");
    await expect(result).toBeVisible();
    await expect(result.getByRole("img", { name: "You with quiff (AI illustration)" })).toBeVisible();
    await expect(result.getByRole("img", { name: "You now (close-up)" })).toBeVisible();
    await expect(result.getByRole("slider", { name: "Compare now and quiff" })).toBeAttached();
    await expect(sheet.getByText(/talk it through with your barber/)).toBeVisible();
    await expect(sheet.getByRole("link", { name: "Save image" })).toHaveAttribute("href", "/api/files/stub/quiff-0.png");
    expect(posts).toEqual([{ mode: "hair", styleId: "quiff", regenerate: false }]);
    await expect(sheet.getByTestId("hair-compare")).toHaveCount(0); // needs two

    await sheet.getByTestId("hair-style-buzz-cut").click();
    await expect(sheet.getByRole("link", { name: "Save image" })).toHaveAttribute("href", "/api/files/stub/buzz-cut-1.png");
    const compare = sheet.getByTestId("hair-compare");
    await expect(compare).toBeVisible();
    await expect(compare.getByRole("img", { name: "Your close-up" })).toBeVisible();
    await expect(compare.getByRole("button", { name: "Show Quiff" })).toBeVisible();
    await compare.getByRole("button", { name: "Show Quiff" }).click();
    await expect(sheet.getByRole("link", { name: "Save image" })).toHaveAttribute("href", "/api/files/stub/quiff-0.png");
    expect(posts).toHaveLength(2); // viewing a style already tried makes no new render

    await sheet.getByRole("button", { name: "Make another take" }).click();
    await expect(sheet.getByRole("link", { name: "Save image" })).toHaveAttribute("href", "/api/files/stub/quiff-2.png");
    expect(posts[2]).toEqual({ mode: "hair", styleId: "quiff", regenerate: true });

    // Women's and all styles are one tap away.
    await sheet.getByRole("button", { name: "Women's" }).click();
    await expect(sheet.getByTestId("hair-style-bob")).toBeVisible();
    await expect(sheet.getByTestId("hair-style-quiff")).toHaveCount(0);
  });

  test("styles already made open straight on the comparison", async ({ page }) => {
    await stub(page, { status: { results: { quiff: "/api/files/stub/quiff-old.png", pompadour: "/api/files/stub/pompadour-old.png" } }, post: () => ({ status: 500, body: {} }) });
    const sheet = await open(page);
    await expect(sheet.getByTestId("hair-compare")).toBeVisible();
    await sheet.getByTestId("hair-style-pompadour").click();
    await expect(sheet.getByTestId("hair-result")).toBeVisible(); // from the cache: no render
  });

  test("shows plain errors, and a safety decline is not told to 'try a clearer photo'", async ({ page }) => {
    await stub(page, {
      post: (n) => (n === 0 ? { status: 502, body: { error: "Gemini declined to edit this photo. Try a different photo of your face, with your hair fully in view.", code: "failed" } } : { status: 429, body: { error: "That's today's 40 renders. The counter resets at midnight.", code: "cap" } }),
    });
    const sheet = await open(page);
    await sheet.getByTestId("hair-style-quiff").click();
    await expect(sheet.getByRole("alert")).toContainText("declined to edit this photo");
    await sheet.getByTestId("hair-style-buzz-cut").click();
    await expect(sheet.getByRole("alert")).toContainText("today's 40 renders");
  });

  test("renders turned off: says how to turn them on and makes no request", async ({ page }) => {
    const posts = await stub(page, { status: { rendering: false } });
    const sheet = await open(page);
    await sheet.getByTestId("hair-style-quiff").click();
    await expect(sheet.getByText(/New renders are off/)).toBeVisible();
    expect(posts).toHaveLength(0);
  });
});
