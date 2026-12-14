import { test as base, expect, type Page } from "@playwright/test";

/**
 * React streams Suspense content into hidden `<div hidden id="S:n">` holders and swaps it into place a
 * moment later; until then the same markup exists twice and strict locators trip over it. Every
 * navigation in these specs waits for the swap to finish.
 */
async function streamSettled(page: Page) {
  await page.waitForFunction(() => !document.querySelector('div[hidden][id^="S:"]'), undefined, { timeout: 15_000 });
}

export const test = base.extend({
  page: async ({ page }, provide) => {
    const goto = page.goto.bind(page);
    const reload = page.reload.bind(page);
    page.goto = async (...args) => {
      const r = await goto(...args);
      await streamSettled(page);
      return r;
    };
    page.reload = async (...args) => {
      const r = await reload(...args);
      await streamSettled(page);
      return r;
    };
    await provide(page);
  },
});

export { expect };
