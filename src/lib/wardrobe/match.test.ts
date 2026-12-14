import { describe, expect, it, vi } from "vitest";
import type { WebSearchResult } from "@/lib/ai/types";
import type { SearchAnswer } from "@/lib/stores/query";
import { cleanDomain, countriesFor, findMatches, matchQueries, mergeResults, seedsFrom, type MatchDeps, type MatchItem } from "./match";
import { extractProductImages, extractProductMeta } from "./product";

const polo: MatchItem = {
  name: "Dark green ribbed polo shirt",
  brand: "Old Navy",
  categoryGroup: "top",
  category: "polo",
  subcategory: "ribbed", // taggers sometimes put a texture here
  colors: [{ name: "dark green", hex: "#1e3c31" }],
  pattern: "stripe",
};
const STORES = ["oldnavy.gapcanada.ca", "oldnavy.gap.com"];
const img = { type: "image" as const, mediaType: "image/jpeg" as const, data: "x" };

function page(name: string, images: string[], price = 24.99) {
  return `<html><head><title>${name} | Old Navy</title><script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Product",
    name,
    brand: { "@type": "Brand", name: "Old Navy" },
    offers: images.map((image) => ({ "@type": "Offer", image, price: String(price), priceCurrency: "CAD", availability: "https://schema.org/InStock" })),
  })}</script></head></html>`;
}

const res = (urls: string[], sources: string[] = []): WebSearchResult<SearchAnswer> => ({
  data: { products: urls.map((url) => ({ url, name: "", categoryGroup: "top", category: "item" })) as SearchAnswer["products"] },
  sources: sources.map((url) => ({ url, title: "" })),
  provider: "gemini",
  searches: 1,
});

function deps(over: Partial<MatchDeps> = {}): MatchDeps {
  const pages: Record<string, string> = {
    "https://oldnavy.gapcanada.ca/browse/product.do?pid=1": page("Textured-Stripe Polo", ["https://oldnavy.gapcanada.ca/webcontent/a.jpg", "https://oldnavy.gapcanada.ca/webcontent/b.jpg"]),
    "https://oldnavy.gapcanada.ca/browse/product.do?pid=2": page("Pique Polo", ["https://oldnavy.gapcanada.ca/webcontent/c.jpg"]),
  };
  return {
    resolveStores: async () => STORES,
    search: async () => res(["https://oldnavy.gapcanada.ca/browse/product.do?pid=2", "https://oldnavy.gapcanada.ca/browse/product.do?pid=1", "https://oldnavy.gapcanada.ca/browse/category.do?cid=5"]),
    fetchPage: async (url) => {
      if (!pages[url]) throw new Error("404");
      return { html: pages[url], finalUrl: url };
    },
    robots: async () => ({ allowed: true, crawlDelaySec: null }),
    sleep: async () => {},
    loadImage: async () => img,
    rank: async (_photo, cands) => cands.map((c, index) => ({ index, score: c.name.includes("Stripe") ? 0.9 : 0.3, reason: "r" })),
    ...over,
  };
}

describe("matchQueries", () => {
  it("searches for the category, not a texture the tagger put in the subcategory, with store words for texture", () => {
    const qs = matchQueries(polo, "men's", STORES);
    expect(qs[0]).toBe("site:oldnavy.gapcanada.ca men's textured polo");
    expect(qs[1]).toBe("site:oldnavy.gapcanada.ca men's green polo");
    expect(qs.some((q) => q.startsWith("site:oldnavy.gap.com"))).toBe(true);
    expect(qs.every((q) => !/ ribbed$/.test(q))).toBe(true);
  });
  it("uses a subcategory that refines the category", () => {
    expect(matchQueries({ ...polo, subcategory: "short-sleeve polo", pattern: null, name: "Polo" }, null, STORES)[0]).toBe("site:oldnavy.gapcanada.ca short-sleeve polo");
  });
});

describe("cleanDomain / countriesFor", () => {
  it("normalises store hosts and refuses marketplaces and IPs", () => {
    expect(cleanDomain("https://www.OldNavy.gapcanada.ca/browse?x=1")).toBe("oldnavy.gapcanada.ca");
    expect(cleanDomain("ae.com")).toBe("ae.com");
    expect(cleanDomain("www.amazon.ca")).toBeNull();
    expect(cleanDomain("10.0.0.1")).toBeNull();
    expect(cleanDomain("not a host")).toBeNull();
  });
  it("puts the local country first", () => {
    expect(countriesFor(["CAD", "INR", "INR"], "America/Toronto")).toEqual(["Canada", "India"]);
    expect(countriesFor(["CAD", "INR"], "Asia/Kolkata")).toEqual(["India", "Canada"]);
    expect(countriesFor(["INR"], "America/New_York")).toEqual(["United States", "India"]);
  });
});

describe("seedsFrom / mergeResults", () => {
  it("keeps product pages on the store, drops listings and other sites, dedupes", () => {
    const seeds = seedsFrom(
      res(["https://oldnavy.gapcanada.ca/browse/product.do?pid=1&utm_source=x", "https://oldnavy.gapcanada.ca/browse/category.do?cid=5", "https://evil.example/p/1"], ["https://oldnavy.gapcanada.ca/browse/product.do?pid=1"]),
      STORES,
      10,
    );
    expect(seeds.map((s) => s.url)).toEqual(["https://oldnavy.gapcanada.ca/browse/product.do?pid=1"]);
  });
  it("resolves search-engine redirect links to the real page", async () => {
    const merged = await mergeResults([res(["https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc"]), null], async () => "https://oldnavy.gapcanada.ca/browse/product.do?pid=9");
    expect(merged.data?.products[0].url).toBe("https://oldnavy.gapcanada.ca/browse/product.do?pid=9");
    expect(merged.searches).toBe(1);
  });
});

describe("findMatches", () => {
  it("reads the pages, collects every product photo and ranks the closest look first", async () => {
    const r = await findMatches({ item: polo, photo: img, countries: ["Canada"], department: "men's" }, deps());
    expect(r.status).toBe("ok");
    expect(r.stores).toEqual(STORES);
    expect(r.candidates.map((c) => c.name)).toEqual(["Textured-Stripe Polo", "Pique Polo"]);
    expect(r.candidates[0]).toMatchObject({ score: 0.9, price: 24.99, currency: "CAD", images: ["https://oldnavy.gapcanada.ca/webcontent/a.jpg", "https://oldnavy.gapcanada.ca/webcontent/b.jpg"] });
  });
  it("needs a brand and a store", async () => {
    expect((await findMatches({ item: { ...polo, brand: null }, photo: img, countries: [], department: null }, deps())).status).toBe("no_brand");
    expect((await findMatches({ item: polo, photo: img, countries: [], department: null }, deps({ resolveStores: async () => [] }))).status).toBe("no_store");
  });
  it("reports a store that blocks every page read", async () => {
    const r = await findMatches({ item: polo, photo: img, countries: [], department: null }, deps({ fetchPage: async () => { throw new Error("403"); } }));
    expect(r.status).toBe("blocked");
  });
  it("still returns candidates (unranked) when the vision step fails, and survives a failed search", async () => {
    const search = vi.fn().mockRejectedValueOnce(new Error("busy")).mockResolvedValue(res(["https://oldnavy.gapcanada.ca/browse/product.do?pid=1"]));
    const r = await findMatches({ item: polo, photo: img, countries: [], department: null }, deps({ search, rank: async () => null }));
    expect(r.status).toBe("ok");
    expect(r.candidates[0].score).toBeNull();
  });
  it("respects robots.txt", async () => {
    const r = await findMatches({ item: polo, photo: img, countries: [], department: null }, deps({ robots: async () => ({ allowed: false, crawlDelaySec: null }) }));
    expect(r.candidates).toHaveLength(0);
  });
});

describe("product photos from offers (Gap / Old Navy style JSON-LD)", () => {
  it("finds the main image and every colour's photo", () => {
    const html = page("Polo", ["https://x.example/a.jpg", "https://x.example/a.jpg", "https://x.example/b.jpg"]);
    expect(extractProductMeta(html, "https://x.example/p").image).toBe("https://x.example/a.jpg");
    expect(extractProductImages(html, "https://x.example/p")).toEqual(["https://x.example/a.jpg", "https://x.example/b.jpg"]);
  });
});
