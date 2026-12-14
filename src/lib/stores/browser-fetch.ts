import "server-only";
/**
 * Page reads for stores that don't answer plain server requests (Myntra times out; many shops render prices with
 * JavaScript). `readPage(url)` tries the SSRF-guarded `safeFetch` first and, only when that fails with a timeout or a
 * 403/429/5xx, opens the page in a normal headless Chrome and returns the rendered HTML.
 *
 * This is an ordinary browser visit: no fingerprint spoofing or bot-protection workarounds. Stores whose bot walls
 * refuse automated browsers (Nykaa Fashion) stay unreadable, and Shop falls back to the search result's own data.
 * robots.txt is still checked by the callers before any page read.
 *
 * Safety: the URL must pass `checkUrl` (public host, DNS-checked). Inside the page, requests to localhost, private
 * networks and non-http(s) schemes are aborted, as are images, fonts and media (not needed, and faster). One shared
 * browser, launched on first use and closed after a minute idle. Off with ATELIER_BROWSER_FETCH=0.
 */
import { safeFetch, FetchFailedError } from "@/lib/wardrobe/product";
import { checkUrl } from "@/lib/wardrobe/url-safety";

const IDLE_MS = 60_000;
const PAGE_TIMEOUT_MS = 20_000;
const SETTLE_MS = 1_500;
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

type Browser = import("playwright").Browser;
const g = globalThis as unknown as { __atelierBrowser?: { browser: Promise<Browser>; timer: ReturnType<typeof setTimeout> | null } };

export const browserFetchEnabled = (env: Record<string, string | undefined> = process.env) => env.ATELIER_BROWSER_FETCH?.trim() !== "0";

/** Hostnames a page must never reach from inside the browser (literal checks; the page URL itself is DNS-checked). */
export function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || h === "metadata.google.internal") return true;
  const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  if (h.includes(":")) return h === "::1" || h === "::" || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80") || h.startsWith("::ffff:");
  return false;
}

async function getBrowser(): Promise<Browser> {
  const state = (g.__atelierBrowser ??= {
    browser: (async () => {
      const { chromium } = await import("playwright");
      const channel = process.env.ATELIER_BROWSER_CHANNEL?.trim() || "chrome";
      try {
        return await chromium.launch({ headless: true, channel });
      } catch {
        return await chromium.launch({ headless: true }); // bundled Chromium, if installed
      }
    })(),
    timer: null,
  });
  if (state.timer) clearTimeout(state.timer);
  state.timer = setTimeout(async () => {
    const s = g.__atelierBrowser;
    g.__atelierBrowser = undefined;
    try {
      await (await s?.browser)?.close();
    } catch {
      /* already gone */
    }
  }, IDLE_MS);
  try {
    return await state.browser;
  } catch (e) {
    g.__atelierBrowser = undefined; // let the next call retry the launch
    throw e;
  }
}

/** Rendered HTML of a public page in headless Chrome. Throws FetchFailedError on failure. */
export async function browserFetch(url: string, timeoutMs = PAGE_TIMEOUT_MS): Promise<{ html: string; finalUrl: string; status: number }> {
  await checkUrl(url);
  const browser = await getBrowser();
  const ctx = await browser.newContext({ userAgent: UA, locale: "en-IN", javaScriptEnabled: true, serviceWorkers: "block" });
  try {
    await ctx.route("**/*", (route) => {
      const req = route.request();
      let u: URL;
      try {
        u = new URL(req.url());
      } catch {
        return route.abort();
      }
      if (!/^https?:$/.test(u.protocol) || isPrivateHost(u.hostname)) return route.abort();
      if (["image", "media", "font"].includes(req.resourceType())) return route.abort();
      return route.continue();
    });
    const page = await ctx.newPage();
    const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    const status = res?.status() ?? 0;
    if (status >= 400) throw new FetchFailedError(`The site responded with ${status}.`);
    if (isPrivateHost(new URL(page.url()).hostname)) throw new FetchFailedError("The page redirected somewhere it shouldn't.");
    await page.waitForTimeout(SETTLE_MS);
    return { html: await page.content(), finalUrl: page.url(), status };
  } catch (e) {
    if (e instanceof FetchFailedError) throw e;
    throw new FetchFailedError(/timeout/i.test(String(e)) ? "The site took too long to respond." : "Couldn't open that page.");
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

/**
 * A public JSON endpoint (a Shopify store's /products.json or /cart.js) read in the same ordinary headless Chrome visit
 * as browserFetch, for stores that refuse plain server requests. Returns the parsed body; throws FetchFailedError.
 */
export async function browserJson(url: string, timeoutMs = PAGE_TIMEOUT_MS): Promise<{ body: unknown; finalUrl: string }> {
  await checkUrl(url);
  const browser = await getBrowser();
  const ctx = await browser.newContext({ userAgent: UA, locale: "en-IN", javaScriptEnabled: true, serviceWorkers: "block" });
  try {
    await ctx.route("**/*", (route) => {
      let u: URL;
      try {
        u = new URL(route.request().url());
      } catch {
        return route.abort();
      }
      if (!/^https?:$/.test(u.protocol) || isPrivateHost(u.hostname)) return route.abort();
      if (["image", "media", "font", "stylesheet"].includes(route.request().resourceType())) return route.abort();
      return route.continue();
    });
    const page = await ctx.newPage();
    const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    const status = res?.status() ?? 0;
    if (status >= 400) throw new FetchFailedError(`The site responded with ${status}.`);
    if (isPrivateHost(new URL(page.url()).hostname)) throw new FetchFailedError("The page redirected somewhere it shouldn't.");
    const text = await page.evaluate(() => document.body?.innerText ?? "");
    try {
      return { body: JSON.parse(text), finalUrl: page.url() };
    } catch {
      throw new FetchFailedError("Not JSON.");
    }
  } catch (e) {
    if (e instanceof FetchFailedError) throw e;
    throw new FetchFailedError(/timeout/i.test(String(e)) ? "The site took too long to respond." : "Couldn't open that page.");
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

/** Only failures a real browser might get past. Unsafe URLs, 404s and oversized pages are final. */
export function worthBrowserRetry(e: unknown): boolean {
  if (!(e instanceof FetchFailedError)) return false;
  return /too long|responded with (403|429|5\d\d)|Couldn't reach/.test(e.message);
}

/** Hosts that only answer the browser, remembered for 12 hours so later pages skip the plain fetch's timeout. */
const BROWSER_ONLY_MS = 12 * 60 * 60 * 1000;
const browserOnly = (): Map<string, number> => ((globalThis as unknown as { __atelierBrowserOnly?: Map<string, number> }).__atelierBrowserOnly ??= new Map());

/** A store page's HTML: plain guarded fetch first, headless Chrome as the fallback. */
export async function readPage(url: string, opts: { maxBytes: number; timeoutMs: number }): Promise<{ html: string; finalUrl: string; via: "fetch" | "browser" }> {
  const host = new URL(url).hostname;
  const until = browserOnly().get(host);
  if (browserFetchEnabled() && until && until > Date.now()) {
    const b = await browserFetch(url);
    return { html: b.html, finalUrl: b.finalUrl, via: "browser" };
  }
  try {
    const r = await safeFetch(url, opts);
    if (r.contentType && !/html|xml/i.test(r.contentType)) throw new FetchFailedError("Not a web page.");
    return { html: r.body.toString("utf8"), finalUrl: r.finalUrl, via: "fetch" };
  } catch (e) {
    if (!browserFetchEnabled() || !worthBrowserRetry(e)) throw e;
    const b = await browserFetch(url);
    browserOnly().set(host, Date.now() + BROWSER_ONLY_MS);
    return { html: b.html, finalUrl: b.finalUrl, via: "browser" };
  }
}
