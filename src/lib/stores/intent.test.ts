import { describe, expect, it } from "vitest";
import { cleanIntent, intentMatch, intentSummary, parseIntent } from "./intent";

const labels = (xs: { label: string }[]) => xs.map((x) => x.label);

describe("reading what the owner is looking for", () => {
  it("blank text is no request", () => {
    expect(parseIntent("")).toBeNull();
    expect(parseIntent("   ")).toBeNull();
    expect(parseIntent(undefined)).toBeNull();
  });

  it("reads kinds, colours, a price ceiling and things to leave out", () => {
    const i = parseIntent("I want to buy a few tshirts next, maybe navy or olive, under ₹1,500. No jackets")!;
    expect(labels(i.wants)).toEqual(["t-shirts"]);
    expect(labels(i.avoids)).toEqual(["jackets"]);
    expect(i.colors.map((c) => c.name)).toEqual(["navy", "olive"]);
    expect(i.maxPrice).toBe(1500);
    expect(intentSummary(i)).toBe("t-shirts, in navy or olive, under 1500, no jackets");
  });

  it("tells t-shirts, shirts, sweatshirts and overshirts apart", () => {
    expect(labels(parseIntent("t-shirts")!.wants)).toEqual(["t-shirts"]);
    expect(labels(parseIntent("a white shirt for work")!.wants)).toEqual(["shirts"]);
    expect(labels(parseIntent("a grey sweatshirt")!.wants)).toEqual(["hoodies and sweatshirts"]);
    expect(labels(parseIntent("an overshirt")!.wants)).toEqual(["overshirts"]);
    expect(labels(parseIntent("tees and jeans")!.wants)).toEqual(["t-shirts", "jeans"]);
  });

  it("reads 2k as 2000 and text with no kind still counts", () => {
    expect(parseIntent("something in olive below 2k")!.maxPrice).toBe(2000);
    const i = parseIntent("something comfy for a beach trip")!;
    expect(i.wants).toEqual([]);
    expect(i.text).toBe("something comfy for a beach trip");
  });

  it("matches named kinds exactly and the rest of the group loosely", () => {
    const tees = parseIntent("t-shirts")!.wants;
    expect(intentMatch({ name: "Boxy Heavyweight Tee", category: "tee", categoryGroup: "top" }, tees)).toBe("exact");
    expect(intentMatch({ name: "Oxford Shirt", category: "shirt", categoryGroup: "top" }, tees)).toBe("group");
    expect(intentMatch({ name: "Cargo Pants", category: "pant", categoryGroup: "bottom" }, tees)).toBeNull();
    const pants = parseIntent("pants")!.wants;
    expect(intentMatch({ name: "Wide Leg Jeans", category: "jean", categoryGroup: "bottom" }, pants)).toBe("exact");
  });

  it("keeps personal details out of what is saved and sent", () => {
    expect(cleanIntent("tees, mail me at a.b@example.com or +91 98765 43210, see https://x.com/a")).toBe("tees, mail me at or , see");
    expect(cleanIntent("x".repeat(500))).toHaveLength(200);
  });
});
