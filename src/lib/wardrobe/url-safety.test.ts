import { describe, expect, it } from "vitest";
import { isPrivateIp, UnsafeUrlError, validateProductUrl } from "./url-safety";

describe("validateProductUrl", () => {
  it.each([
    "https://www.myntra.com/kurtas/fabindia/123",
    "http://shop.example.co.in/p/abc?x=1",
    "https://example.com:443/item",
    "https://8.8.8.8/product",
  ])("accepts public http(s) url %s", (u) => {
    expect(validateProductUrl(u).toString()).toContain("/");
  });

  it.each([
    ["ftp://example.com/x", /http and https/],
    ["file:///etc/passwd", /http and https/],
    ["javascript:alert(1)", /http and https/],
    ["not a url", /valid link/],
    ["http://localhost:3000/api", /Local|port/],
    ["http://127.0.0.1/", /Private/],
    ["http://10.1.2.3/", /Private/],
    ["http://192.168.1.10/", /Private/],
    ["http://172.20.0.1/", /Private/],
    ["http://169.254.169.254/latest/meta-data", /Private/],
    ["http://[::1]/", /Private/],
    ["http://[fd00::1]/", /Private/],
    ["http://[::ffff:127.0.0.1]/", /Private/],
    ["http://0.0.0.0/", /Private/],
    ["http://2130706433/", /not allowed/],
    ["http://0x7f000001/", /not allowed/],
    ["http://printer/", /internal/],
    ["http://nas.local/", /internal/],
    ["http://api.internal/", /internal/],
    ["https://user:pass@example.com/", /credentials/],
    ["https://example.com:22/", /port/],
  ])("rejects %s", (u, msg) => {
    expect(() => validateProductUrl(u)).toThrow(UnsafeUrlError);
    expect(() => validateProductUrl(u)).toThrow(msg);
  });
});

describe("isPrivateIp", () => {
  it("classifies v4 ranges", () => {
    expect(isPrivateIp("100.64.0.1")).toBe(true);
    expect(isPrivateIp("172.15.255.255")).toBe(false);
    expect(isPrivateIp("172.32.0.1")).toBe(false);
    expect(isPrivateIp("1.1.1.1")).toBe(false);
    expect(isPrivateIp("224.0.0.1")).toBe(true);
  });
  it("classifies v6 ranges", () => {
    expect(isPrivateIp("fe80::1")).toBe(true);
    expect(isPrivateIp("2606:4700:4700::1111")).toBe(false);
    expect(isPrivateIp("::ffff:7f00:1")).toBe(true);
  });
  it("treats non-IPs as unsafe", () => {
    expect(isPrivateIp("example.com")).toBe(true);
  });
});
