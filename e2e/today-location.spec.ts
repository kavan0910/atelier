import { expect, test } from "./fixtures";
import { isolate } from "./helpers";

/** Regression: the Today location was kept only in one browser and the device choice wasn't kept at all. */
test("a picked city is saved on the account and used on the next visit; bad or cross-site writes are refused", async ({ page }) => {
  await isolate(page);
  const put = (data: unknown, headers?: Record<string, string>) => page.request.put("/api/today/location", { data, headers });

  expect((await put({ mode: "place", place: { name: "Nowhere", lat: 500, lon: 0 } })).status()).toBe(400);
  expect((await put({ mode: "place", place: { name: "Lisbon", lat: 38.72, lon: -9.14 } }, { origin: "https://evil.example", "sec-fetch-site": "cross-site" })).status()).toBe(403);

  const saved = await put({ mode: "place", place: { name: "Lisbon", lat: 38.72, lon: -9.14 } });
  expect(saved.ok()).toBe(true);
  expect((await (await page.request.get("/api/today/location")).json()).location).toEqual({ mode: "place", place: { name: "Lisbon", lat: 38.72, lon: -9.14 } });

  // A fresh browser (no local storage) still asks for Lisbon's weather.
  const weather = page.waitForRequest((r) => r.url().includes("/api/weather?lat=38.72&lon=-9.14"));
  await page.goto("/today");
  await weather;

  // "Use my location" mode keeps the last place found and opens on it (location access denied here).
  expect((await put({ mode: "device", last: { name: "Porto", lat: 41.15, lon: -8.61 } })).ok()).toBe(true);
  const porto = page.waitForRequest((r) => r.url().includes("/api/weather?lat=41.15&lon=-8.61"));
  await page.goto("/today");
  await porto;
  expect((await (await page.request.get("/api/today/location")).json()).location.mode).toBe("device");

  // Leave the account as other tests expect it: nothing chosen.
  await put({ mode: "device", last: null });
});
