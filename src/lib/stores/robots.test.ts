import { describe, expect, it } from "vitest";
import { isAllowed, parseRobots } from "./robots";

const TXT = `
# comment
User-agent: Googlebot
Disallow: /

User-agent: *
Disallow: /checkout
Disallow: /*?q=
Allow: /checkout/help$
Crawl-delay: 2
`;

describe("robots", () => {
  it("uses the * group and longest-match wins", () => {
    const r = parseRobots(TXT);
    expect(r.crawlDelaySec).toBe(2);
    expect(isAllowed(r, "/shirts/roadster/123/buy")).toBe(true);
    expect(isAllowed(r, "/checkout/cart")).toBe(false);
    expect(isAllowed(r, "/checkout/help")).toBe(true);
    expect(isAllowed(r, "/shirts?q=navy")).toBe(false);
  });
  it("an Atelier-specific group beats *", () => {
    const r = parseRobots(`User-agent: *\nAllow: /\n\nUser-agent: atelier\nDisallow: /`);
    expect(isAllowed(r, "/anything")).toBe(false);
  });
  it("no rules means allowed", () => expect(isAllowed(parseRobots(""), "/x")).toBe(true));
});
