import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extractMyntra, extractStoreProduct, fillImageTemplate } from "./extract";

const fx = (f: string) => readFileSync(path.join(import.meta.dirname, "__fixtures__", f), "utf8");

describe("Myntra product JSON", () => {
  it("reads name, brand, price, MRP, stock and a sized image from window.__myx", () => {
    const p = extractStoreProduct(fx("myntra-pdp.html"), "https://www.myntra.com/shirts/roadster/x/2296114/buy");
    expect(p).toMatchObject({ source: "myntra", name: "Roadster Men Navy Blue Cotton Overshirt", brand: "Roadster", price: 1499, mrp: 2499, currency: "INR", inStock: true });
    expect(p.image).toBe("https://assets.myntassets.com/h_720,q_90,w_540/v1/assets/images/2296114/2024/roadster-navy.jpg");
  });
  it("marks a product with every size gone as out of stock", () => {
    expect(extractMyntra(fx("myntra-soldout.html"))).toMatchObject({ inStock: false, price: 999, mrp: 1999 });
  });
  it("is not used on other sites", () => {
    expect(extractStoreProduct(fx("myntra-pdp.html"), "https://example.com/p/1").source).toBe("generic");
  });
  it("fills size placeholders", () => expect(fillImageTemplate("http://a/h_($height),w_($width)/x.jpg")).toBe("https://a/h_720,w_540/x.jpg"));
});

describe("generic pages", () => {
  it("JSON-LD price, list price and availability", () => {
    const p = extractStoreProduct(fx("jsonld-product.html"), "https://shop.example.ca/p/overshirt");
    expect(p).toMatchObject({ source: "generic", name: "Relaxed Linen Overshirt", brand: "Example", price: 59.9, mrp: 89.9, currency: "CAD", inStock: true, image: "https://shop.example.ca/img/overshirt.jpg" });
  });
  it("JSON-LD out of stock", () => expect(extractStoreProduct(fx("jsonld-oos.html"), "https://x.in/p").inStock).toBe(false));
  it("embedded Next.js data with an MRP", () => {
    const p = extractStoreProduct(fx("next-data.html"), "https://ethnic.example.in/p/1");
    expect(p).toMatchObject({ price: 2999, mrp: 4999, brand: "Example Ethnic", inStock: true });
  });
  it("a bot wall has no price", () => expect(extractStoreProduct(fx("bot-wall.html"), "https://x.com/p").price).toBeNull());
});
