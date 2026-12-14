import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { hashPassword, verifyPassword } from "../password";
import {
  generateSessionToken,
  hashSessionToken,
  isSessionExpired,
  looksLikeToken,
  sessionExpiry,
  shouldRefreshSession,
} from "../tokens";
import { RateLimiter } from "../rate-limit";
import { SESSION_TTL_MS, rpIdForHost, safeNext } from "../constants";
import { ALL_QUIZ_LOOKS, QUIZ_LOOKS, QUIZ_LOOKS_INDIAN, quizLooksFor, seedTasteProfile } from "../style-quiz";

describe("password hashing", () => {
  it("hashes with a random salt and verifies", async () => {
    const a = await hashPassword("correct horse battery");
    const b = await hashPassword("correct horse battery");
    expect(a).not.toEqual(b);
    expect(a.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("correct horse battery", a)).toBe(true);
    expect(await verifyPassword("correct horse batterY", a)).toBe(false);
  });
  it("rejects short passwords and malformed hashes", async () => {
    await expect(hashPassword("short")).rejects.toThrow();
    expect(await verifyPassword("whatever1", "garbage")).toBe(false);
    expect(await verifyPassword("whatever1", "scrypt$1$2$3$$")).toBe(false);
    expect(await verifyPassword("whatever1", null)).toBe(false);
  });
});

describe("session tokens", () => {
  it("generates high-entropy tokens and stores only a hash", () => {
    const t = generateSessionToken();
    expect(looksLikeToken(t)).toBe(true);
    expect(generateSessionToken()).not.toEqual(t);
    const h = hashSessionToken(t);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain(t);
    expect(hashSessionToken(t)).toEqual(h);
    expect(looksLikeToken("../../etc")).toBe(false);
  });
  it("expires after 30 days and slides", () => {
    const now = 1_700_000_000_000;
    const exp = sessionExpiry(now);
    expect(exp - now).toBe(SESSION_TTL_MS);
    expect(isSessionExpired(exp, now + SESSION_TTL_MS - 1)).toBe(false);
    expect(isSessionExpired(exp, now + SESSION_TTL_MS)).toBe(true);
    expect(shouldRefreshSession(exp, now + 60_000)).toBe(false); // fresh: no write
    expect(shouldRefreshSession(exp, now + 2 * 86_400_000)).toBe(true);
    expect(shouldRefreshSession(exp, now + SESSION_TTL_MS + 1)).toBe(false); // expired: no revive
  });
});

describe("rate limiter", () => {
  it("blocks after max failures within the window and resets", () => {
    const rl = new RateLimiter(3, 1000);
    for (let i = 0; i < 3; i++) {
      expect(rl.check("ip", 0).ok).toBe(true);
      rl.hit("ip", 0);
    }
    expect(rl.check("ip", 10).ok).toBe(false);
    expect(rl.check("other", 10).ok).toBe(true);
    expect(rl.check("ip", 1001).ok).toBe(true);
    rl.hit("ip", 1001);
    rl.reset("ip");
    expect(rl.check("ip", 1002).ok).toBe(true);
  });
});

describe("helpers", () => {
  it("sanitises redirects", () => {
    expect(safeNext("/wardrobe")).toBe("/wardrobe");
    expect(safeNext("//evil.com")).toBe("/today");
    expect(safeNext("https://evil.com")).toBe("/today");
    expect(safeNext("/login")).toBe("/today");
    expect(safeNext(null)).toBe("/today");
  });
  it("picks the RP ID for the request host", () => {
    process.env.RP_ID = "localhost,atelier.tail1234.ts.net";
    expect(rpIdForHost("localhost:3000")).toBe("localhost");
    expect(rpIdForHost("atelier.tail1234.ts.net")).toBe("atelier.tail1234.ts.net");
    expect(rpIdForHost("unknown.host")).toBe("localhost");
    delete process.env.RP_ID;
  });
});

describe("style quiz", () => {
  const onDisk = (img: string) => existsSync(join(process.cwd(), "public", img));

  it("defaults to 16 Western-led looks across formality", () => {
    expect(QUIZ_LOOKS).toHaveLength(16);
    expect(quizLooksFor(false)).toEqual(QUIZ_LOOKS);
    expect(QUIZ_LOOKS.every((l) => l.tradition === "western")).toBe(true);
    expect(new Set(QUIZ_LOOKS.map((l) => l.id)).size).toBe(16);
    expect(new Set(QUIZ_LOOKS.map((l) => l.formality)).size).toBe(4);
    for (const l of ALL_QUIZ_LOOKS) expect(onDisk(l.image), l.image).toBe(true);
  });
  it("swaps Indian and fusion looks in when Indian wear is on", () => {
    const on = quizLooksFor(true);
    expect(on).toHaveLength(16);
    expect(new Set(on.map((l) => l.id)).size).toBe(16);
    expect(new Set(on.map((l) => l.tradition))).toEqual(new Set(["western", "indian", "fusion"]));
    expect(on.filter((l) => l.tradition !== "western")).toHaveLength(QUIZ_LOOKS_INDIAN.length);
    expect(new Set(on.map((l) => l.formality)).size).toBe(4);
  });
  it("seeds a deterministic taste profile", () => {
    const answers = quizLooksFor(true).map((l) => ({ lookId: l.id, liked: l.tradition !== "western" }));
    const a = seedTasteProfile(answers);
    expect(a).toEqual(seedTasteProfile(answers));
    expect(a).toContain("Indian");
    expect(a).toContain("Ivory chikankari");
    expect(seedTasteProfile([])).toBe("");
    expect(seedTasteProfile(answers.map((x) => ({ ...x, liked: false })))).toContain("unknown");
  });
  it("keeps Indian framing out of a Western-only quiz", () => {
    const answers = QUIZ_LOOKS.map((l) => ({ lookId: l.id, liked: l.id === "q05" || l.id === "q06" }));
    const p = seedTasteProfile(answers);
    expect(p).toContain("Winter parka");
    expect(p).not.toMatch(/Indian|Western|fusion/);
  });
});
