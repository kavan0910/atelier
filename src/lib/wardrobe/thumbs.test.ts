import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { imageUrl } from "./constants";

describe("screen-sized image URLs", async () => {
  const { thumbWidth, isResizable } = await import("./thumbs");
  it("rounds a requested width up to an allowed one, capped at the largest", () => {
    expect(thumbWidth("320")).toBe(320);
    expect(thumbWidth("400")).toBe(640);
    expect(thumbWidth("5000")).toBe(960);
    expect(thumbWidth(null)).toBeNull();
    expect(thumbWidth("abc")).toBeNull();
    expect(thumbWidth("-3")).toBeNull();
  });
  it("only resizes photos", () => {
    expect(isResizable("uploads/u/a.png")).toBe(true);
    expect(isResizable("uploads/u/a.JPG")).toBe(true);
    expect(isResizable("uploads/u/a.pdf")).toBe(false);
  });
  it("adds ?w= only to stored photos", () => {
    expect(imageUrl("uploads/u/item 1.png", 320)).toBe("/api/files/uploads/u/item%201.png?w=320");
    expect(imageUrl("uploads/u/a.png")).toBe("/api/files/uploads/u/a.png");
    expect(imageUrl("/demo/tee.png", 320)).toBe("/demo/tee.png");
    expect(imageUrl("https://cdn.example.com/a.jpg", 320)).toBe("https://cdn.example.com/a.jpg");
    expect(imageUrl(null, 320)).toBeNull();
  });
});
