import { describe, expect, it } from "vitest";
import { BUDGET_CURRENCIES, DEFAULT_HOME_CURRENCY, convertWith, currencySymbol, formatMoney, normCurrency } from "./currency";

const T = { base: "CAD", rates: { INR: 60, USD: 0.75 } };

describe("formatMoney", () => {
  it("uses ₹ with Indian digit grouping", () => {
    expect(formatMoney(123456, "INR")).toBe("₹1,23,456");
    expect(formatMoney(12345678, "INR")).toBe("₹1,23,45,678");
    expect(formatMoney(999.5, "INR")).toBe("₹999.50");
  });
  it("uses $ for Canadian dollars and US$ for US dollars (en-CA)", () => {
    expect(formatMoney(1299.5, "CAD")).toBe("$1,299.50");
    expect(formatMoney(49, "cad")).toBe("$49");
    expect(formatMoney(20, "USD")).toBe("US$20");
  });
  it("defaults the home currency to CAD", () => {
    expect(DEFAULT_HOME_CURRENCY).toBe("CAD");
    expect(BUDGET_CURRENCIES[0]).toBe("CAD");
  });
  it("drops decimals for whole amounts and rounds near-whole", () => {
    expect(formatMoney(100.001, "CAD")).toBe("$100");
  });
  it("handles compact, unknown and invalid values", () => {
    expect(formatMoney(150000, "INR", { compact: true })).toMatch(/^₹1\.5L$/);
    expect(formatMoney(10, null)).toBe("10");
    expect(formatMoney(Number.NaN, "INR")).toBe("—");
  });
  it("symbols", () => {
    expect(currencySymbol("INR")).toBe("₹");
    expect(currencySymbol("CAD")).toBe("$");
  });
});

describe("convertWith", () => {
  it("converts from and to the base", () => {
    expect(convertWith(T, 10, "CAD", "INR")).toBe(600);
    expect(convertWith(T, 600, "INR", "CAD")).toBe(10);
  });
  it("crosses through the base", () => {
    expect(convertWith(T, 600, "INR", "USD")).toBeCloseTo(7.5, 10);
  });
  it("identity, case-insensitive, unknown → null", () => {
    expect(convertWith(T, 5, "eur", "EUR")).toBe(5);
    expect(convertWith(T, 5, "inr", "cad")).toBeCloseTo(5 / 60);
    expect(convertWith(T, 5, "INR", "JPY")).toBeNull();
    expect(convertWith(T, 5, "nope", "CAD")).toBeNull();
  });
  it("normCurrency", () => {
    expect(normCurrency(" inr ")).toBe("INR");
    expect(normCurrency("rupees")).toBeNull();
  });
});
