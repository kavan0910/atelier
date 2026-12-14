import { describe, expect, it } from "vitest";
import { extractProductMeta, parsePrice } from "./product";

const page = (head: string, body = "") => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;

describe("extractProductMeta", () => {
  it("reads a JSON-LD Product with offers", () => {
    const html = page(`
      <title>Ignored title</title>
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[]}</script>
      <script type="application/ld+json">
        {"@context":"https://schema.org/","@type":"Product","name":"Ivory Chikankari Kurta",
         "image":["/img/kurta-1.jpg","/img/kurta-2.jpg"],
         "brand":{"@type":"Brand","name":"Lucknow Looms"},
         "offers":{"@type":"Offer","price":"2,499.00","priceCurrency":"inr"}}
      </script>`);
    expect(extractProductMeta(html, "https://shop.example.in/p/kurta")).toEqual({
      name: "Ivory Chikankari Kurta",
      brand: "Lucknow Looms",
      image: "https://shop.example.in/img/kurta-1.jpg",
      price: 2499,
      currency: "INR",
      description: null,
    });
  });

  it("handles @graph, array @type, ImageObject and AggregateOffer", () => {
    const html = page(`<script type="application/ld+json">
      {"@graph":[{"@type":"WebPage","name":"x"},
        {"@type":["Product","Thing"],"name":"Navy Bandhgala","brand":"House of Jodhpur",
         "image":{"@type":"ImageObject","url":"https://cdn.example.com/b.jpg"},
         "offers":{"@type":"AggregateOffer","lowPrice":189.5,"priceCurrency":"CAD"}}]}
    </script>`);
    const m = extractProductMeta(html, "https://example.com/");
    expect(m).toMatchObject({ name: "Navy Bandhgala", brand: "House of Jodhpur", image: "https://cdn.example.com/b.jpg", price: 189.5, currency: "CAD" });
  });

  it("reads variant offers on a ProductGroup", () => {
    const html = page(`<script type="application/ld+json">
      {"@type":"ProductGroup","name":"Juttis","image":"//cdn.example.com/j.png",
       "hasVariant":[{"@type":"Product","offers":{"price":1800,"priceCurrency":"INR"}}]}
    </script>`);
    expect(extractProductMeta(html, "https://example.com/")).toMatchObject({ price: 1800, currency: "INR", image: "https://cdn.example.com/j.png" });
  });

  it("falls back to OpenGraph and product meta tags", () => {
    const html = page(`
      <meta property="og:title" content="Linen Shirt — White">
      <meta property="og:image" content="https://img.example.com/shirt.webp">
      <meta property="og:site_name" content="Example Store">
      <meta property="product:price:amount" content="59.00">
      <meta property="product:price:currency" content="CAD">`);
    expect(extractProductMeta(html, "https://example.com/p")).toMatchObject({
      name: "Linen Shirt — White",
      image: "https://img.example.com/shirt.webp",
      brand: "Example Store",
      price: 59,
      currency: "CAD",
    });
  });

  it("survives malformed JSON-LD and uses <title>", () => {
    const html = page(`<title> Plain   Page </title><script type="application/ld+json">{not json</script>`);
    expect(extractProductMeta(html, "https://example.com/")).toMatchObject({ name: "Plain Page", image: null, price: null });
  });

  it("drops non-http image urls", () => {
    const html = page(`<meta property="og:image" content="javascript:alert(1)">`);
    expect(extractProductMeta(html, "https://example.com/").image).toBeNull();
  });
});

describe("parsePrice", () => {
  it.each([
    ["₹1,299.00", 1299],
    ["1.299,00", 1299],
    ["$49", 49],
    [12.5, 12.5],
    ["", null],
    ["free", null],
  ] as const)("%s → %s", (input, out) => {
    expect(parsePrice(input)).toBe(out);
  });
});
