import { expect, test } from "./fixtures";
import { content, isolate } from "./helpers";

test.beforeEach(async ({ page }) => isolate(page));

test("the budget meter shows CAD by default, without an INR meter", async ({ page }) => {
  await page.goto("/shop");
  await expect(page.getByRole("heading", { name: "Shop", level: 1 })).toBeVisible();
  const budgets = page.getByRole("region", { name: "Monthly budgets" });
  await expect(budgets.getByText("Monthly budget", { exact: true })).toBeVisible();
  await expect(budgets.getByText("INR budget", { exact: true })).toHaveCount(0);
});

test("a budget set in Me → Money is reflected on Shop", async ({ page }) => {
  await page.goto("/me#settings");
  const cad = page.getByLabel("CAD monthly budget");
  await cad.scrollIntoViewIfNeeded();
  // INR stays available, one tap away.
  await expect(page.getByLabel("INR monthly budget")).toHaveCount(0);
  await page.getByRole("button", { name: "Add an INR budget" }).click();
  const inr = page.getByLabel("INR monthly budget");
  await expect(inr).toBeEditable();
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/shop/settings") && r.request().method() === "PATCH");
  await inr.fill("25000");
  await cad.fill("400");
  const res = await saved;
  expect(res.ok()).toBe(true);
  expect((await res.json()).settings.budgets).toMatchObject({ INR: 25000, CAD: 400 });

  await page.goto("/shop");
  const budgets = page.getByRole("region", { name: "Monthly budgets" });
  await expect(budgets.getByRole("meter", { name: "INR budget used" })).toHaveAttribute("aria-valuemax", "25000");
  await expect(budgets.getByRole("meter", { name: "CAD budget used" })).toHaveAttribute("aria-valuemax", "400");
  await expect(budgets.getByText("left").first()).toBeVisible();
  await expect(budgets.getByText("No budgets yet.")).toHaveCount(0);
});

test("the gap suggestion and wishlist are visible", async ({ page }) => {
  await page.goto("/shop");
  await expect(content(page).getByText("The one piece that unlocks the most")).toBeVisible();
  await expect(page.getByRole("tab", { name: /Wishlist\s*1/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "Wishlist", exact: true })).toBeVisible();
  await expect(content(page).getByText("Tan suede loafers", { exact: true })).toBeVisible();
});

test("insights tab renders cost-per-wear and declutter", async ({ page }) => {
  await page.goto("/shop");
  await page.getByRole("tab", { name: "Insights" }).click();
  await expect(page.getByRole("tab", { name: "Insights" })).toHaveAttribute("aria-selected", "true");
  const panel = content(page).getByRole("tabpanel");
  await expect(panel.getByRole("region", { name: "Wardrobe value" })).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Best value" })).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Worst value" })).toBeVisible();
  await expect(panel.getByText("Declutter", { exact: true })).toBeVisible();
  await expect(panel.locator("section[aria-labelledby=declutter]").getByRole("heading")).toBeVisible();
});

test.describe("your stores", () => {
  test("without an AI key the section explains what is needed", async ({ page }) => {
    // Indian stores are suggested only with an INR budget; an earlier test in this file sets one.
    const reset = await page.request.patch("/api/shop/settings", { data: { budgets: { INR: null } } });
    expect(reset.ok()).toBe(true);
    await page.goto("/shop");
    const stores = page.getByRole("region", { name: "Your stores" });
    await expect(stores.getByText("Store picks need a Gemini or Anthropic key")).toBeVisible();
    await expect(stores.getByRole("group", { name: "Suggested stores" }).getByRole("button", { name: /Add Simons/ })).toBeVisible();
    await expect(stores.getByRole("button", { name: /Add Myntra/ })).toHaveCount(0);
  });

  test("add a store by name, then remove it", async ({ page }) => {
    await page.goto("/shop");
    const stores = page.getByRole("region", { name: "Your stores" });
    await stores.getByLabel("Store name or web address").fill("Simons");
    const added = page.waitForResponse((r) => r.url().endsWith("/api/shop/stores") && r.request().method() === "POST");
    await stores.getByRole("button", { name: "Add store" }).click();
    expect((await added).status()).toBe(201);
    await expect(stores.getByRole("heading", { name: "Simons" })).toBeVisible();
    await expect(stores.getByText("Waiting for an AI key. Simons is searched as soon as one is set.")).toBeVisible();
    // Already added: it leaves the suggestions and a second add is refused.
    await expect(stores.getByRole("button", { name: /Add Simons/ })).toHaveCount(0);
    await stores.getByLabel("Store name or web address").fill("simons.ca");
    await stores.getByRole("button", { name: "Add store" }).click();
    await expect(stores.getByRole("alert")).toHaveText("Simons is already in your stores.");

    await stores.getByRole("button", { name: "Remove Simons" }).click();
    const removed = page.waitForResponse((r) => /\/api\/shop\/stores\/[^/]+$/.test(r.url()) && r.request().method() === "DELETE");
    await stores.getByRole("button", { name: "Remove Simons" }).click();
    expect((await removed).ok()).toBe(true);
    await expect(stores.getByRole("heading", { name: "Simons" })).toHaveCount(0);
    await expect(stores.getByRole("button", { name: /Add Simons/ })).toBeVisible();
  });

  test("say what you're looking for, see how Atelier reads it, then clear it", async ({ page }) => {
    await page.goto("/shop");
    const stores = page.getByRole("region", { name: "Your stores" });
    const box = stores.getByLabel("What are you looking for?");
    await expect(box).toHaveValue("");
    // An example fills the box; nothing is saved until Find this.
    await stores.getByRole("group", { name: "Examples" }).getByRole("button", { name: "A few t-shirts" }).click();
    await expect(box).toHaveValue("A few t-shirts");
    await box.fill("A few t-shirts, maybe navy, under 1500. No jackets");
    const saved = page.waitForResponse((r) => r.url().endsWith("/api/shop/settings") && r.request().method() === "PATCH");
    await stores.getByRole("button", { name: "Find this" }).click();
    expect((await saved).ok()).toBe(true);
    await expect(stores.getByText("Putting first: t-shirts, in navy, under 1500, no jackets.", { exact: false })).toBeVisible();
    await expect(stores.getByRole("button", { name: "Find this" })).toBeDisabled();
    // It stays after a reload.
    await page.reload();
    await expect(page.getByRole("region", { name: "Your stores" }).getByLabel("What are you looking for?")).toHaveValue("A few t-shirts, maybe navy, under 1500. No jackets");
    await page.getByRole("region", { name: "Your stores" }).getByRole("button", { name: "Clear" }).click();
    await expect(page.getByRole("region", { name: "Your stores" }).getByLabel("What are you looking for?")).toHaveValue("");
    await expect(page.getByRole("region", { name: "Your stores" }).getByRole("button", { name: "Clear" })).toHaveCount(0);
  });

  test("local and private addresses are refused", async ({ page }) => {
    await page.goto("/shop");
    const stores = page.getByRole("region", { name: "Your stores" });
    await stores.getByLabel("Store name or web address").fill("http://192.168.1.10/");
    await stores.getByRole("button", { name: "Add store" }).click();
    await expect(stores.getByRole("alert")).toHaveText("Private network addresses are not allowed.");
  });
});

test.describe("fragrance and caps", () => {
  test("Atelier starts you with shops for each, under a price limit; you can add your own and remove them", async ({ page }) => {
    await page.goto("/shop");
    const extras = page.getByRole("region", { name: "Fragrance & caps" });
    await expect(extras).toBeVisible();
    await expect(extras.getByText(/up to .+ for fragrance \(.+ for designer bottles\) and .+ for caps/)).toBeVisible();
    const fragrance = extras.getByRole("group", { name: /^Fragrance/ });
    const caps = extras.getByRole("group", { name: /^Caps/ });
    // Starter shops are there, and they don't count against the clothing store limit.
    await expect(fragrance.getByRole("heading", { level: 3, name: /^Fragrance \d+ of 12 shops$/ })).toBeVisible();
    expect(await fragrance.getByRole("button", { name: /^Remove / }).count()).toBeGreaterThan(1);
    expect(await caps.getByRole("button", { name: /^Remove / }).count()).toBeGreaterThan(1);
    await expect(page.getByRole("region", { name: "Your stores" }).getByText(/\d+ of 30/)).toBeVisible();

    // A perfume encyclopedia isn't a shop: refused, with why.
    await fragrance.getByLabel("Perfume shop name or web address").fill("fragrantica.com");
    await fragrance.getByRole("button", { name: "Add", exact: true }).click();
    await expect(fragrance.getByRole("alert")).toContainText("is a perfume encyclopedia, not a shop");

    // Add your own caps shop.
    await caps.getByLabel("Cap shop name or web address").fill("Mango");
    const added = page.waitForResponse((r) => r.url().endsWith("/api/shop/stores") && r.request().method() === "POST");
    await caps.getByRole("button", { name: "Add", exact: true }).click();
    expect((await added).status()).toBe(201);
    await expect(caps.getByRole("heading", { name: "Mango" })).toBeVisible();
    // It's a caps shop, not a clothing store.
    await expect(page.getByRole("region", { name: "Your stores" }).getByRole("heading", { name: "Mango" })).toHaveCount(0);
    await caps.getByRole("button", { name: "Remove Mango" }).click();
    const removed = page.waitForResponse((r) => /\/api\/shop\/stores\/[^/]+$/.test(r.url()) && r.request().method() === "DELETE");
    await caps.getByRole("button", { name: "Remove Mango" }).click();
    expect((await removed).ok()).toBe(true);
    await expect(caps.getByRole("heading", { name: "Mango" })).toHaveCount(0);
  });
});

test.describe("your perfumes", () => {
  test("add a perfume you own; it's sorted into a scent family, Today suggests one, and you can remove it", async ({ page }) => {
    await page.goto("/shop");
    const box = page.getByRole("region", { name: /Your perfumes/ });
    await box.getByLabel("Perfume name").fill("Ocean Breeze");
    await box.getByLabel("Brand (optional)").fill("Test House");
    const added = page.waitForResponse((r) => r.url().endsWith("/api/fragrances") && r.request().method() === "POST");
    await box.getByRole("button", { name: "Add perfume" }).click();
    expect((await added).status()).toBe(201);
    const list = box.getByRole("list", { name: "Your perfumes" });
    await expect(list.getByText("Ocean Breeze")).toBeVisible();
    await expect(list.getByText("aquatic")).toBeVisible(); // no AI key in tests: the name decides
    await box.getByLabel("Perfume name").fill("Ocean Breeze");
    await box.getByLabel("Brand (optional)").fill("Test House");
    await box.getByRole("button", { name: "Add perfume" }).click();
    await expect(box.getByRole("alert")).toHaveText("Ocean Breeze is already in your collection.");

    await page.goto("/today");
    await expect(page.getByTestId("scent-today").filter({ visible: true })).toContainText("Scent for today: Ocean Breeze");

    await page.goto("/shop");
    await page.getByRole("region", { name: /Your perfumes/ }).getByRole("button", { name: "Remove Ocean Breeze" }).click();
    await expect(page.getByRole("region", { name: /Your perfumes/ }).getByRole("list", { name: "Your perfumes" })).toHaveCount(0);
  });
});

test.describe("wardrobe perfumes", () => {
  test("the Perfumes tab: add what you own, set your taste and budget; suggestions explain what's needed without an AI key", async ({ page }) => {
    await page.goto("/wardrobe");
    await page.getByRole("tab", { name: /Perfumes/ }).click();
    await expect(page.getByRole("heading", { name: "Perfumes", level: 1 })).toBeVisible();
    const box = page.getByRole("region", { name: /Your perfumes/ });
    await box.getByLabel("Perfume name").fill("Vanilla Tonka Night");
    await box.getByRole("button", { name: "Add perfume" }).click();
    await expect(box.getByRole("list", { name: "Your perfumes" }).getByText("Vanilla Tonka Night")).toBeVisible();
    await expect(box.getByText("sweet gourmand")).toBeVisible();
    await expect(page.getByRole("tab", { name: /Perfumes/ })).toContainText("1");

    const taste = page.getByRole("region", { name: "Your taste" });
    await taste.getByRole("button", { name: "Dupes and inspired-by" }).click();
    await taste.getByLabel(/Budget per bottle/).fill("2500");
    await taste.getByLabel("In your words (optional)").fill("Love Sauvage, nothing too sweet");
    const saved = page.waitForResponse((r) => r.url().endsWith("/api/fragrances/prefs") && r.request().method() === "PUT");
    await taste.getByRole("button", { name: "Save taste" }).click();
    const body = await (await saved).json();
    expect(body.prefs).toMatchObject({ styles: ["crowd", "dupes"], maxPrice: 2500, notes: "Love Sauvage, nothing too sweet" });
    expect(body.cap).toBe(2500);

    const tryList = page.getByRole("region", { name: "Perfumes to try" });
    await expect(tryList.getByText(/need a Gemini or Anthropic key/)).toBeVisible();

    // Clean up for other tests.
    await box.getByRole("button", { name: "Remove Vanilla Tonka Night" }).click();
    await expect(box.getByRole("list", { name: "Your perfumes" })).toHaveCount(0);
  });
});

test("Me → Settings: Fragrance & caps limits save and set the perfume and cap limits in Shop", async ({ page }) => {
  await page.goto("/me#settings");
  const per = page.getByLabel(/^Most per bottle/);
  await per.scrollIntoViewIfNeeded();
  await expect(page.getByText(/spent on perfume this month/)).toBeVisible();
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/shop/settings") && r.request().method() === "PATCH" && (r.request().postData() ?? "").includes('"caps":40'));
  await page.getByLabel(/^Perfume per month/).fill("120");
  await per.fill("90");
  await page.getByLabel(/^Most per cap/).fill("40");
  const body = await (await saved).json();
  expect(body.settings.fragrance).toMatchObject({ monthly: 120, perBottle: 90, caps: 40 });
  // Shop reads the same limits.
  const stores = await (await page.request.get("/api/shop/stores")).json();
  expect(stores.extras.caps).toMatchObject({ fragrance: 90, caps: 40 });
  // Clear them again (back to the usual limits).
  const cleared = page.waitForResponse((r) => r.url().endsWith("/api/shop/settings") && r.request().method() === "PATCH" && (r.request().postData() ?? "").includes('"caps":null'));
  await page.getByLabel(/^Perfume per month/).fill("");
  await per.fill("");
  await page.getByLabel(/^Most per cap/).fill("");
  expect((await (await cleared).json()).settings.fragrance).toMatchObject({ monthly: null, perBottle: null, caps: null });
});
