import { describe, expect, it } from "vitest";
import { catalogCandidates, fitsDepartment, parseCatalog, pickText, productSitemaps, sitemapProducts, type ShopifyProduct } from "./shopify";

const tee: ShopifyProduct = {
  title: "Gothic Relaxed Tee",
  handle: "gothic-relaxed-tee-in-plum",
  vendor: "Almost Gods",
  product_type: "",
  tags: ["Category: Tees", "Menswear"],
  variants: [
    { price: "5500.00", compare_at_price: null, available: false },
    { price: "4900.00", compare_at_price: "6500.00", available: true },
  ],
  images: [{ src: "https://cdn.shopify.com/s/files/tee.jpg" }],
  options: [{ name: "Size", values: ["S", "M"] }],
};

describe("shopify catalogue", () => {
  it("parses a /products.json body and rejects anything else", () => {
    expect(parseCatalog({ products: [tee] })).toHaveLength(1);
    expect(parseCatalog({ items: [] })).toBeNull();
    expect(parseCatalog("<html>")).toBeNull();
  });

  it("turns an in-stock product into a verified candidate: cheapest live variant, compare-at as MRP", () => {
    const [c] = catalogCandidates([tee], { origin: "https://almostgods.com", currency: "INR", frame: "masculine" });
    expect(c).toMatchObject({
      url: "https://almostgods.com/products/gothic-relaxed-tee-in-plum",
      name: "Gothic Relaxed Tee",
      brand: "Almost Gods",
      price: 4900,
      mrp: 6500,
      currency: "INR",
      priceVerified: true,
      categoryGroup: "top",
      image: "https://cdn.shopify.com/s/files/tee.jpg",
    });
  });

  it("skips sold-out pieces, non-clothing and pieces it can't categorise", () => {
    const soldOut = { ...tee, handle: "a", variants: [{ price: "100", available: false }] };
    const gift = { ...tee, handle: "b", title: "Gift Card", tags: [] };
    const unknown = { ...tee, handle: "c", title: "Mystery Bundle", tags: [] };
    expect(catalogCandidates([soldOut, gift, unknown], { origin: "https://x.com", currency: "INR", frame: "neutral" })).toEqual([]);
  });

  it("keeps the wearer's department and unisex pieces, drops the other department", () => {
    expect(fitsDepartment("Linen Shirt Menswear", "masculine")).toBe(true);
    expect(fitsDepartment("Cropped Top Womens", "masculine")).toBe(false);
    expect(fitsDepartment("Unisex Hoodie", "masculine")).toBe(true);
    expect(fitsDepartment("Linen Shirt Menswear", "feminine")).toBe(false);
    expect(fitsDepartment("Cropped Top Womens", "neutral")).toBe(true);
  });

  it("reads colour from the colour option and caps the list", () => {
    const coloured = { ...tee, handle: "d", title: "Boxy Shirt", options: [{ name: "Color", values: ["Olive"] }] };
    const [c] = catalogCandidates([coloured], { origin: "https://x.com", currency: "INR", frame: "neutral" });
    expect(c.colors[0]?.name).toBe("olive");
    const many = Array.from({ length: 10 }, (_, i) => ({ ...tee, handle: `t${i}` }));
    expect(catalogCandidates(many, { origin: "https://x.com", currency: "INR", frame: "neutral", max: 4 })).toHaveLength(4);
  });
});

describe("shopify sitemap fallback (when /products.json is throttled)", () => {
  const origin = "https://farak.co";
  it("finds the product sitemaps in the index, same host only", () => {
    const index = `<?xml version="1.0"?><sitemapindex><sitemap><loc>https://farak.co/sitemap_products_1.xml?from=1&amp;to=9</loc></sitemap><sitemap><loc>https://farak.co/sitemap_pages_1.xml</loc></sitemap><sitemap><loc>https://evil.example/sitemap_products_1.xml</loc></sitemap></sitemapindex>`;
    expect(productSitemaps(index, origin)).toEqual(["https://farak.co/sitemap_products_1.xml?from=1&to=9"]);
  });

  it("lists product pages newest first with their titles, skipping the home page and other hosts", () => {
    const xml = `<urlset>
      <url><loc>https://farak.co/</loc><lastmod>2026-12-01T00:00:00Z</lastmod></url>
      <url><loc>https://farak.co/products/old-tee</loc><lastmod>2026-01-01T00:00:00Z</lastmod><image:image><image:title>Old Tee</image:title></image:image></url>
      <url><loc>https://farak.co/products/ivory-mirage-sweatshirt</loc><lastmod>2026-11-30T10:00:00Z</lastmod><image:image><image:title><![CDATA[Ivory Mirage Sweatshirt]]></image:title></image:image></url>
      <url><loc>https://other.co/products/x</loc><lastmod>2026-12-02T00:00:00Z</lastmod></url>
    </urlset>`;
    expect(sitemapProducts(xml, origin)).toEqual([
      { url: "https://farak.co/products/ivory-mirage-sweatshirt", title: "Ivory Mirage Sweatshirt" },
      { url: "https://farak.co/products/old-tee", title: "Old Tee" },
    ]);
    expect(sitemapProducts(xml, origin, 1)).toHaveLength(1);
  });
});

describe("children's and womenswear cuts", () => {
  it("never picks children's clothing, in any department", () => {
    for (const f of ["masculine", "feminine", "neutral"] as const) {
      expect(fitsDepartment("The Happymess • Tee (Kids Edition)", f)).toBe(false);
      expect(fitsDepartment("Toddler Graphic Tee", f)).toBe(false);
      expect(fitsDepartment("Boys' Polo 8-10 Years", f)).toBe(false);
    }
  });
  it("treats baby tees, crop tops and dresses as womenswear for a masculine wardrobe, but not dress shirts", () => {
    expect(fitsDepartment("Last Judgement Baby Tee", "masculine")).toBe(false);
    expect(fitsDepartment("Baewatch Baby Tee bluorng.com products floty croptop", "masculine")).toBe(false);
    expect(fitsDepartment("Bison Ladybird Top", "masculine")).toBe(false);
    expect(fitsDepartment("Linen Midi Dress", "masculine")).toBe(false);
    expect(fitsDepartment("White Poplin Dress Shirt", "masculine")).toBe(true);
    expect(fitsDepartment("Herald Relaxed Tee", "masculine")).toBe(true);
    expect(fitsDepartment("Last Judgement Baby Tee", "feminine")).toBe(true);
  });
  it("reads the product URL slug too", () => {
    expect(fitsDepartment(pickText({ name: "Baewatch", url: "https://bluorng.com/products/floty-croptop" }), "masculine")).toBe(false);
    expect(fitsDepartment(pickText({ name: "Regular Fit Zip-Up Bomber Jacket", url: "https://www.snitch.com/men-jackets/x/1/buy" }), "masculine")).toBe(true);
  });
});

describe("not clothing", () => {
  it("leaves out stationery and homeware a fashion label also sells", async () => {
    const { NOT_APPAREL } = await import("./shopify");
    for (const t of ["Black Boro Diary", "2737 BC Ceramic Tile (Set of 2)", "Room Spray", "Indigo Cushion Cover"]) expect(NOT_APPAREL.test(t)).toBe(true);
    for (const t of ["Bandhani Bandana in Silk", "Shillong Jammies - Navy", "Ace Blue Textured Cotton Polo"]) expect(NOT_APPAREL.test(t)).toBe(false);
  });
});
