import { describe, expect, it } from "vitest";
import { OUTPUT_COPY_RULE, plainCopy } from "./copy";

describe("plainCopy", () => {
  it.each([
    ["A solid base — a couple of tweaks.", "A solid base, a couple of tweaks."],
    ["Linen shirt – white", "Linen shirt, white"],
    ["Ends here—good.", "Ends here, good."],
    ["Score 9–10 for the day", "Score 9 to 10 for the day"],
    ["Swap tee → shirt", "Swap tee to shirt"],
    ["  Too   many  spaces ", "Too many spaces"],
    ["Trailing dash —.", "Trailing dash."],
  ])("%s", (input, out) => {
    expect(plainCopy(input)).toBe(out);
  });

  it("leaves hyphenated words alone", () => {
    expect(plainCopy("A well-balanced, full-length look.")).toBe("A well-balanced, full-length look.");
  });
});

describe("OUTPUT_COPY_RULE", () => {
  it("states the dash, arrow and emoji rules without breaking them", () => {
    expect(OUTPUT_COPY_RULE).toMatch(/no em dashes or en dashes/i);
    expect(OUTPUT_COPY_RULE).toMatch(/no arrows/i);
    expect(OUTPUT_COPY_RULE).toMatch(/no emojis/i);
    expect(OUTPUT_COPY_RULE).not.toMatch(/[—–→]/);
  });
});
