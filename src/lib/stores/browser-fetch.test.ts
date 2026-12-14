import { describe, expect, it } from "vitest";
import { FetchFailedError } from "@/lib/wardrobe/product";
import { browserFetchEnabled, isPrivateHost, worthBrowserRetry } from "./browser-fetch";

describe("browser fetch guards", () => {
  it("treats loopback, private, link-local and internal hosts as private", () => {
    for (const h of ["localhost", "app.localhost", "printer.local", "db.internal", "127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.5", "169.254.169.254", "100.100.1.1", "0.0.0.0", "::1", "[::1]", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) {
      expect(isPrivateHost(h), h).toBe(true);
    }
    for (const h of ["www.myntra.com", "assets.myntassets.com", "8.8.8.8", "172.32.0.1", "2606:4700::1111"]) expect(isPrivateHost(h), h).toBe(false);
  });
  it("retries in the browser only for timeouts, bot walls and server errors", () => {
    expect(worthBrowserRetry(new FetchFailedError("The site took too long to respond."))).toBe(true);
    expect(worthBrowserRetry(new FetchFailedError("The site responded with 403."))).toBe(true);
    expect(worthBrowserRetry(new FetchFailedError("The site responded with 503."))).toBe(true);
    expect(worthBrowserRetry(new FetchFailedError("The site responded with 404."))).toBe(false);
    expect(worthBrowserRetry(new FetchFailedError("That page is too large to read."))).toBe(false);
    expect(worthBrowserRetry(new Error("unsafe"))).toBe(false);
  });
  it("can be switched off", () => {
    expect(browserFetchEnabled({})).toBe(true);
    expect(browserFetchEnabled({ ATELIER_BROWSER_FETCH: "0" })).toBe(false);
  });
});
