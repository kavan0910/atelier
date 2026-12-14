import { describe, expect, it } from "vitest";
import { UnsafeUrlError } from "@/lib/wardrobe/url-safety";
import { isOnDomain, nameFromDomain, normaliseStoreInput, registrableDomain, StoreInputError, storeSuggestions } from "./domain";

describe("normaliseStoreInput", () => {
  it("maps known names and aliases to their domain", () => {
    expect(normaliseStoreInput("Myntra")).toMatchObject({ domain: "myntra.com", name: "Myntra", currency: "INR", known: true });
    expect(normaliseStoreInput("  tata cliq ")).toMatchObject({ domain: "tatacliq.com", name: "Tata CLiQ" });
    expect(normaliseStoreInput("H&M")).toMatchObject({ domain: "hm.com" });
    expect(normaliseStoreInput("simons")).toMatchObject({ domain: "simons.ca", currency: "CAD" });
  });

  it("reduces URLs and bare hosts to the registrable domain", () => {
    expect(normaliseStoreInput("myntra.com").domain).toBe("myntra.com");
    expect(normaliseStoreInput("https://www.myntra.com/shirts?p=2").domain).toBe("myntra.com");
    expect(normaliseStoreInput("www2.hm.com/en_in/index.html")).toMatchObject({ domain: "hm.com", name: "H&M" });
    expect(normaliseStoreInput("shop.snitch.co.in")).toMatchObject({ domain: "snitch.co.in", name: "Snitch", currency: "INR" });
  });

  it("names and prices unknown stores from the domain", () => {
    expect(normaliseStoreInput("https://www.some-label.ca/")).toMatchObject({ domain: "some-label.ca", name: "Some Label", currency: "CAD", known: false });
    expect(normaliseStoreInput("fancy.example.com", "CAD")).toMatchObject({ domain: "example.com", currency: "CAD" });
  });

  it("asks for a web address when a name is unknown", () => {
    expect(() => normaliseStoreInput("Bewakoof")).toThrow(StoreInputError);
    expect(() => normaliseStoreInput("Bewakoof")).toThrow(/bewakoof\.com/);
    expect(() => normaliseStoreInput("   ")).toThrow(StoreInputError);
  });

  it("rejects local, private and odd addresses (SSRF guard)", () => {
    for (const bad of ["http://localhost:3000", "localhost", "http://127.0.0.1/", "10.0.0.1", "192.168.1.20", "http://[::1]/", "router.local", "http://user:pw@myntra.com", "ftp://myntra.com", "http://169.254.169.254/latest", "metadata.google.internal", "8.8.8.8"]) {
      expect(() => normaliseStoreInput(bad), bad).toThrow();
    }
    expect(() => normaliseStoreInput("http://10.1.2.3")).toThrow(UnsafeUrlError);
  });
});

describe("helpers", () => {
  it("registrableDomain", () => {
    expect(registrableDomain("a.b.myntra.com")).toBe("myntra.com");
    expect(registrableDomain("www.snitch.co.in")).toBe("snitch.co.in");
    expect(registrableDomain("zara.com")).toBe("zara.com");
  });
  it("nameFromDomain", () => expect(nameFromDomain("the-souled-store.com")).toBe("The Souled Store"));
  it("isOnDomain", () => {
    expect(isOnDomain("https://www.myntra.com/x/1/buy", "myntra.com")).toBe(true);
    expect(isOnDomain("https://myntra.com.evil.io/x", "myntra.com")).toBe(false);
    expect(isOnDomain("https://notmyntra.com/x", "myntra.com")).toBe(false);
  });
  it("suggestions skip stores already added and are never auto-added", () => {
    const s = storeSuggestions(["simons.ca"]);
    expect(s.map((x) => x.domain)).not.toContain("simons.ca");
    expect(s.map((x) => x.name)).toEqual(expect.arrayContaining(["Aritzia", "Uniqlo", "COS", "Zara", "H&M", "SSENSE", "Roots"]));
  });
  it("suggests Canadian/global stores by default, Indian stores only when asked for", () => {
    const def = storeSuggestions([]);
    expect(def.slice(0, 2).map((x) => x.name)).toEqual(["Simons", "Aritzia"]);
    expect(def.every((x) => x.currency === "CAD")).toBe(true);
    expect(def.map((x) => x.name)).not.toContain("Myntra");
    const indian = storeSuggestions([], { indian: true });
    expect(indian.map((x) => x.name)).toEqual(expect.arrayContaining(["Myntra", "Ajio"]));
    // Canadian/global stay first
    expect(indian[0].name).toBe("Simons");
    expect(indian.findIndex((x) => x.name === "Myntra")).toBeGreaterThan(indian.findIndex((x) => x.name === "Sporting Life"));
  });
  it("new stores default to CAD unless the domain is Indian", () => {
    expect(normaliseStoreInput("example-shop.com")).toMatchObject({ currency: "CAD", known: false });
    expect(normaliseStoreInput("example-shop.co.in")).toMatchObject({ currency: "INR" });
    expect(normaliseStoreInput("Zara")).toMatchObject({ currency: "CAD" });
    expect(normaliseStoreInput("Myntra")).toMatchObject({ currency: "INR" });
    expect(normaliseStoreInput("Frank & Oak")).toMatchObject({ domain: "frankandoak.com", currency: "CAD" });
  });
});
