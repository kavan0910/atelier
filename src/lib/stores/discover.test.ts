import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { WebSearchResult } from "@/lib/ai/types";
import { canonicalUrl, collectSeeds, discoverStore, guessGroup, looksLikeListing, type DiscoverDeps } from "./discover";
import type { SearchAnswer, SearchBrief } from "./query";

const fx = (f: string) => readFileSync(path.join(import.meta.dirname, "__fixtures__", f), "utf8");
const brief: SearchBrief = { system: "s", prompt: "p", queries: [] };

const answer = (over: Partial<WebSearchResult<SearchAnswer>> = {}): WebSearchResult<SearchAnswer> => ({
  provider: "anthropic",
  searches: 3,
  data: {
    products: [
      { url: "https://www.myntra.com/shirts/roadster/overshirt/2296114/buy?utm_source=x", name: "Roadster overshirt", price: 1599, categoryGroup: "outerwear", category: "overshirt", color: { name: "navy", hex: "#1F2A44" }, formality: 3, warmth: 2, occasions: ["casual"] },
      { url: "https://www.myntra.com/joggers/hrx/olive/111/buy", name: "HRX joggers", price: 999, categoryGroup: "bottom", category: "joggers" },
      { url: "https://www.ajio.com/p/123", name: "Off-domain", price: 500, categoryGroup: "top", category: "shirt" },
      { url: "https://www.myntra.com/men-shirts", name: "A listing", price: 0, categoryGroup: "top", category: "shirt" },
    ],
  },
  sources: [{ url: "https://www.myntra.com/kurtas/fabindia/white-kurta/999/buy", title: "Fabindia White Cotton Kurta" }],
  ...over,
});

function deps(pages: Record<string, string | Error>, over: Partial<DiscoverDeps> = {}): DiscoverDeps & { fetched: string[] } {
  const fetched: string[] = [];
  return {
    fetched,
    search: vi.fn(async () => answer()),
    fetchPage: async (url) => {
      fetched.push(url);
      const p = pages[url];
      if (p == null || p instanceof Error) throw p ?? new Error("404");
      return { html: p, finalUrl: url };
    },
    robots: async () => ({ allowed: true, crawlDelaySec: null }),
    sleep: async () => undefined,
    ...over,
  };
}

const OVERSHIRT = "https://www.myntra.com/shirts/roadster/overshirt/2296114/buy";
const JOGGERS = "https://www.myntra.com/joggers/hrx/olive/111/buy";
const KURTA = "https://www.myntra.com/kurtas/fabindia/white-kurta/999/buy";

describe("discoverStore", () => {
  it("verifies prices from the page, drops sold-out items and keeps search-only results unverified", async () => {
    const d = deps({ [OVERSHIRT]: fx("myntra-pdp.html"), [JOGGERS]: fx("myntra-soldout.html"), [KURTA]: new Error("403") });
    const r = await discoverStore({ store: { domain: "myntra.com", currency: "INR" }, brief, maxSearches: 4, maxPages: 8 }, d);
    expect(d.search).toHaveBeenCalledWith(expect.objectContaining({ domains: ["myntra.com"], maxSearches: 4, task: "shop" }));
    expect(d.fetched).toEqual([OVERSHIRT, JOGGERS, KURTA]);
    expect(r.status).toBe("ok");
    expect(r.candidates).toHaveLength(1);
    expect(r.candidates[0]).toMatchObject({ url: OVERSHIRT, name: "Roadster Men Navy Blue Cotton Overshirt", price: 1499, mrp: 2499, priceVerified: true, categoryGroup: "outerwear", colors: [{ name: "navy", hex: "#1F2A44" }] });
    // The kurta came only from raw search results with no price: unverifiable, dropped.
    expect(r.dropped).toEqual([{ url: JOGGERS, why: "out_of_stock" }, { url: KURTA, why: "unverifiable" }]);
  });

  it("falls back to the search result's price when the site blocks reads, and reports blocked", async () => {
    const d = deps({}, { robots: async () => ({ allowed: false, crawlDelaySec: null }) });
    const r = await discoverStore({ store: { domain: "myntra.com", currency: "INR" }, brief, maxSearches: 4, maxPages: 8 }, d);
    expect(d.fetched).toEqual([]);
    expect(r.status).toBe("blocked");
    expect(r.candidates.map((c) => [c.name, c.price, c.priceVerified])).toEqual([["Roadster overshirt", 1599, false], ["HRX joggers", 999, false]]);
  });

  it("stops reading pages at the cap and waits between reads", async () => {
    const sleep = vi.fn(async () => undefined);
    const d = deps({ [OVERSHIRT]: fx("myntra-pdp.html"), [JOGGERS]: fx("bot-wall.html") }, { sleep });
    const r = await discoverStore({ store: { domain: "myntra.com", currency: "INR" }, brief, maxSearches: 2, maxPages: 2, delayMs: 1234 }, d);
    expect(d.fetched).toHaveLength(2);
    expect(sleep).toHaveBeenCalledWith(1234);
    expect(r.pagesRead).toBe(1);
    expect(r.pagesBlocked).toBe(1);
    expect(r.candidates.find((c) => c.url === JOGGERS)).toMatchObject({ priceVerified: false, price: 999 });
  });

  it("no results when the search finds nothing", async () => {
    const d = deps({}, { search: async () => ({ provider: "gemini", searches: 1, data: null, sources: [] }) });
    expect((await discoverStore({ store: { domain: "myntra.com", currency: "INR" }, brief, maxSearches: 1, maxPages: 1 }, d)).status).toBe("no_results");
  });
});

describe("helpers", () => {
  it("canonicalUrl strips tracking and hashes", () => {
    expect(canonicalUrl("http://WWW.Myntra.com/a/1/buy/?utm_source=g&size=M#reviews")).toBe("https://www.myntra.com/a/1/buy?size=M");
    expect(canonicalUrl("javascript:alert(1)")).toBeNull();
  });
  it("looksLikeListing", () => {
    expect(looksLikeListing("https://www.myntra.com/")).toBe(true);
    expect(looksLikeListing("https://www.ajio.com/search/?text=shirt")).toBe(true);
    expect(looksLikeListing("https://www.example.com/collections/shirts")).toBe(true);
    expect(looksLikeListing("https://www.example.com/collections/shirts/products/navy-shirt")).toBe(false);
    expect(looksLikeListing(OVERSHIRT)).toBe(false);
  });
  it("collectSeeds keeps on-domain product pages, model answers first", () => {
    const { seeds, offDomain } = collectSeeds(answer(), "myntra.com", 10);
    expect(seeds.map((s) => s.url)).toEqual([OVERSHIRT, JOGGERS, KURTA]);
    expect(offDomain).toEqual(["https://www.ajio.com/p/123"]);
  });
  it("guessGroup", () => expect(guessGroup("Fabindia White Cotton Kurta")).toEqual({ categoryGroup: "ethnic_top", category: "kurta" }));
  it("guessGroup reads whole words, not fragments", () => {
    expect(guessGroup("Oversized Short Sleeve Tee")?.categoryGroup).toBe("top");
    expect(guessGroup("Bootcut Jeans")?.categoryGroup).toBe("bottom");
    expect(guessGroup("Baggy Cargo Pants")?.categoryGroup).toBe("bottom");
    expect(guessGroup("Watchtower Graphic T-Shirt")?.categoryGroup).toBe("top");
    expect(guessGroup("Spring Linen Shirt")?.categoryGroup).toBe("top");
    expect(guessGroup("Linen Shorts")).toEqual({ categoryGroup: "bottom", category: "short" });
    expect(guessGroup("Satin Slip Dresses")).toEqual({ categoryGroup: "one_piece", category: "dress" });
    expect(guessGroup("White Dress Shirt")?.categoryGroup).toBe("top");
    expect(guessGroup("Leather Belt")?.categoryGroup).toBe("accessory");
    expect(guessGroup("Steel Analog Watch")?.categoryGroup).toBe("watch");
  });
});

describe("discoverStore with suggested queries", () => {
  it("runs short parallel searches for the queries, merges them and resolves search redirects", async () => {
    const search = vi.fn(async (o: { prompt: string }) =>
      o.prompt.startsWith("Search Google for:")
        ? answer({ data: { products: [{ url: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc", name: "Linen shirt", price: 899, categoryGroup: "top", category: "shirt" }] }, sources: [] })
        : answer({ data: { products: [] }, sources: [] }),
    );
    const d = deps({}, { search: search as unknown as DiscoverDeps["search"], resolveUrl: async () => "https://www.myntra.com/shirts/x/linen/555/buy" });
    const r = await discoverStore({ store: { domain: "myntra.com", currency: "INR" }, brief: { ...brief, queries: ["men's ecru linen shirt", "men's olive chinos"] }, maxSearches: 4, maxPages: 0 }, d);
    expect(search).toHaveBeenCalledTimes(3); // the full brief + one per query
    expect(search.mock.calls.some(([o]) => (o as { prompt: string }).prompt.includes("site:myntra.com men's ecru linen shirt"))).toBe(true);
    expect(r.candidates.map((c) => c.url)).toContain("https://www.myntra.com/shirts/x/linen/555/buy");
  });

  it("survives a failed query search and keeps the brief's results", async () => {
    let n = 0;
    const search = vi.fn(async () => {
      if (n++ === 1) throw new Error("busy");
      return answer();
    });
    const r = await discoverStore({ store: { domain: "myntra.com", currency: "INR" }, brief: { ...brief, queries: ["a", "b"] }, maxSearches: 4, maxPages: 0 }, deps({}, { search: search as unknown as DiscoverDeps["search"] }));
    expect(r.candidates.length).toBeGreaterThan(0);
  });

  it("keeps the single-search behaviour when there are no suggested queries", async () => {
    const d = deps({});
    await discoverStore({ store: { domain: "myntra.com", currency: "INR" }, brief, maxSearches: 4, maxPages: 0 }, d);
    expect(d.search).toHaveBeenCalledTimes(1);
  });
});
