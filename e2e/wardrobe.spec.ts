import { type Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { content, isolate } from "./helpers";

test.beforeEach(async ({ page }) => isolate(page));

// Every garment card, wherever it hangs: on a category rail or on the "In the wash" hook.
const cards = (page: Page) => page.locator('#content main [data-testid="wardrobe-item"]');

async function openItem(page: Page, name: string) {
  await page.getByRole("searchbox", { name: "Search wardrobe" }).fill(name);
  await cards(page).filter({ hasText: name }).first().getByRole("button").click();
  const sheet = page.getByRole("dialog", { name });
  await expect(sheet).toBeVisible();
  return sheet;
}

test.describe("wardrobe", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/wardrobe");
    await expect(page.getByRole("heading", { name: "Wardrobe", level: 1 })).toBeVisible();
  });

  test("search, group chips and the filter sheet narrow the grid", async ({ page }) => {
    const all = await cards(page).count();
    expect(all).toBeGreaterThan(20);

    await page.getByRole("searchbox", { name: "Search wardrobe" }).fill("jeans");
    await expect(cards(page).first()).toContainText(/jeans/i);
    for (const t of await cards(page).allInnerTexts()) expect(t.toLowerCase()).toContain("jeans");
    await page.getByRole("searchbox", { name: "Search wardrobe" }).fill("");

    await page.getByRole("button", { name: "Bottoms", exact: true }).click();
    await expect(page.getByRole("button", { name: "Bottoms", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => cards(page).count()).toBeLessThan(all);
    await page.getByRole("button", { name: "All", exact: true }).click();
    await expect.poll(() => cards(page).count()).toBe(all);

    await page.getByRole("button", { name: /^Filters/ }).click();
    const sheet = page.getByRole("dialog", { name: "Filter" });
    await sheet.getByRole("button", { name: "wedding", exact: true }).click();
    const show = sheet.getByRole("button", { name: /^Show \d+/ });
    const n = Number((await show.innerText()).match(/\d+/)![0]);
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(all);
    await show.click();
    await expect(page.getByRole("button", { name: "Filters (1)" })).toBeVisible();
    await expect(cards(page)).toHaveCount(n);
  });

  test("each kind of piece gets its own controls: laundry for clothes, condition for shoes, a wash for a beanie, none for a perfume or a belt", async ({ page }) => {
    // A perfume filed under accessories (as a photo add would file it).
    const made = await page.request.post("/api/items", { data: { categoryGroup: "accessory", category: "fragrance", name: "Test Oud Eau de Parfum", status: "owned" } });
    expect(made.ok()).toBe(true);
    const perfumeId = (await made.json()).item.id as string;
    await page.reload();

    let sheet = await openItem(page, "Olive piqué polo");
    await expect(sheet.getByRole("region", { name: "Laundry" }).getByRole("radio", { name: "In laundry" })).toBeVisible();
    await page.keyboard.press("Escape");

    sheet = await openItem(page, "White leather sneakers");
    const cond = sheet.getByRole("region", { name: "Condition" });
    await expect(cond.getByRole("radio", { name: "Needs a clean" })).toBeVisible();
    await expect(sheet.getByRole("radio", { name: "In laundry" })).toHaveCount(0);
    await cond.getByRole("radio", { name: "Needs a clean" }).click();
    await expect(cond.getByRole("button", { name: "Mark ready" })).toBeVisible();
    await cond.getByRole("button", { name: "Mark ready" }).click();
    await expect(cond.getByRole("radio", { name: "Ready" })).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");

    sheet = await openItem(page, "Charcoal rib beanie");
    await expect(sheet.getByRole("region", { name: "Wash" }).getByRole("radio", { name: "Needs a wash" })).toBeVisible();
    await page.keyboard.press("Escape");

    for (const name of ["Brown leather belt", "Test Oud Eau de Parfum"]) {
      sheet = await openItem(page, name);
      await expect(sheet.getByRole("radio")).toHaveCount(0);
      await expect(sheet.getByRole("region", { name: "Wear" }).getByRole("button", { name: "Wore it today" })).toBeVisible();
      await page.keyboard.press("Escape");
    }
    // The perfume: its own section, a scent, no fabric, fit or warmth.
    sheet = await openItem(page, "Test Oud Eau de Parfum");
    await expect(sheet.getByText("Fragrance", { exact: true }).first()).toBeVisible();
    await expect(sheet.getByText("leather and oud")).toBeVisible();
    await expect(sheet.getByText("Keep cool and out of sunlight")).toBeVisible();
    await expect(sheet.getByLabel("Fit")).toHaveCount(0);
    await expect(sheet.getByRole("radiogroup", { name: "Warmth" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.request.delete(`/api/items/${perfumeId}`);
  });

  test("item sheet: edit details and mark clean", async ({ page }) => {
    const sheet = await openItem(page, "Olive piqué polo");
    // Put it in the laundry, then mark it clean again.
    await sheet.getByRole("radio", { name: "In laundry" }).click();
    await expect(sheet.getByRole("radio", { name: "In laundry" })).toHaveAttribute("aria-checked", "true");
    await sheet.getByRole("button", { name: "Mark clean" }).click();
    await expect(sheet.getByRole("radio", { name: "Clean" })).toHaveAttribute("aria-checked", "true");
    await expect(sheet.getByRole("button", { name: "Mark clean" })).toHaveCount(0);

    // Edit the name and save.
    await sheet.getByLabel("Name", { exact: true }).fill("Olive piqué polo (weekend)");
    await sheet.getByRole("button", { name: "Save changes" }).click();
    await expect(sheet.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await page.keyboard.press("Escape");

    await page.reload();
    await page.getByRole("searchbox", { name: "Search wardrobe" }).fill("weekend");
    await expect(cards(page)).toHaveCount(1);
    await expect(cards(page).first()).toContainText("Olive piqué polo (weekend)");
    await expect(cards(page).first()).not.toContainText(/laundry/i);
  });

  test("grid view shows the same pieces; the item page moves along its strip", async ({ page }) => {
    const all = await cards(page).count();
    await page.getByRole("radio", { name: "Grid" }).click();
    await expect(page.getByRole("radio", { name: "Grid" })).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => cards(page).count()).toBe(all);
    await page.getByRole("radio", { name: "Rail" }).click();

    const sheet = await openItem(page, "Olive piqué polo");
    // The strip turns the orbit to another piece of the same rail; the page follows it.
    const next = sheet.getByTestId("item-strip").getByRole("button", { name: /^Show / }).first();
    const target = ((await next.getAttribute("aria-label")) ?? "").replace(/^Show /, "");
    await next.click();
    await expect(page.getByRole("dialog", { name: target })).toBeVisible();
    await expect(page.getByRole("dialog", { name: target }).getByText("Cost per wear", { exact: true })).toBeVisible();
  });

  test("wishlist tab lists wished-for pieces", async ({ page }) => {
    await page.getByRole("tab", { name: /Wishlist/ }).click();
    await expect(page.getByRole("heading", { name: "Wishlist", level: 1 })).toBeVisible();
    await expect(cards(page).filter({ hasText: "Tan suede loafers" })).toHaveCount(1);
    await cards(page).filter({ hasText: "Tan suede loafers" }).first().getByRole("button").click();
    const sheet = page.getByRole("dialog", { name: "Tan suede loafers" });
    await expect(sheet.getByRole("button", { name: "I bought it" })).toBeVisible();
  });
});

test.describe("add", () => {
  test("each add mode renders", async ({ page }) => {
    await page.goto("/add");
    await expect(page.getByRole("heading", { name: "Add a piece", level: 1 })).toBeVisible();
    const modes = page.getByRole("navigation", { name: "Ways to add" });
    const expectations: [string, RegExp][] = [
      ["Photo", /One piece, shot flat/],
      ["Bulk", /whole camera roll/],
      ["Link", /Paste a product page/],
      ["Outfit", /mirror selfie/],
    ];
    for (const [label, blurb] of expectations) {
      await modes.getByRole("button", { name: label, exact: true }).click();
      await expect(modes.getByRole("button", { name: label, exact: true })).toHaveAttribute("aria-current", "page");
      await expect(content(page).getByText(blurb)).toBeVisible();
    }
    // No AI key: outfit splitting explains why it's unavailable.
    await expect(content(page).getByText(/AI tagging is off/)).toBeVisible();
    await expect(content(page).getByText(/outfit splitting needs AI/)).toBeVisible();
  });

  test("product link ingest refuses internal addresses (SSRF guard)", async ({ page }) => {
    await page.goto("/add?mode=link");
    const url = page.getByLabel("Product link");
    for (const [target, message] of [
      ["http://127.0.0.1/product/1", "Private network addresses are not allowed."],
      ["http://localhost/admin", "Local or internal addresses are not allowed."],
      ["http://example.com:3200/", "That port is not allowed."],
      ["http://169.254.169.254/latest/meta-data", "Private network addresses are not allowed."],
    ] as const) {
      await url.fill(target);
      const res = page.waitForResponse((r) => r.url().endsWith("/api/ingest/link"));
      await page.getByRole("button", { name: "Fetch" }).click();
      expect((await res).status()).toBe(400);
      await expect(content(page).getByText(message)).toBeVisible();
      // The manual-entry fallback is offered instead.
      await expect(page.getByRole("button", { name: /Save to wishlist review/ })).toBeVisible();
    }
  });
});
