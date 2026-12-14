import { describe, expect, it } from "vitest";
import { INVITE_ALPHABET, formatInviteCode, generateInviteCode, hashInviteCode, normalizeInviteCode } from "../invite-code";

describe("invite codes", () => {
  it("are 8 characters from an alphabet without look-alikes, and different every time", () => {
    const codes = new Set(Array.from({ length: 500 }, generateInviteCode));
    expect(codes.size).toBe(500);
    for (const c of codes) {
      expect(c).toHaveLength(8);
      expect([...c].every((ch) => INVITE_ALPHABET.includes(ch))).toBe(true);
    }
    expect(INVITE_ALPHABET).not.toMatch(/[01OIL]/);
  });
  it("accept what people type: lower case, spaces, the dash", () => {
    expect(normalizeInviteCode("k7qm-4xpa")).toBe("K7QM4XPA");
    expect(normalizeInviteCode(" K7QM 4XPA ")).toBe("K7QM4XPA");
    expect(formatInviteCode("K7QM4XPA")).toBe("K7QM-4XPA");
  });
  it("reject anything that can't be a code", () => {
    for (const bad of ["", "K7QM", "K7QM4XPA9", "K7QM-4XP0", "K7QM-4XP!", 12345678, null]) expect(normalizeInviteCode(bad)).toBeNull();
  });
  it("are stored only as a hash", () => {
    expect(hashInviteCode("K7QM4XPA")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashInviteCode("K7QM4XPA")).not.toContain("K7QM");
  });
});
