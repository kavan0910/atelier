import { afterEach, describe, expect, it } from "vitest";
import { keyEnvFor, serverKeysApply, withoutKeys } from "./key-policy";
import { apiKeyHint, decryptApiKey, encryptApiKey, validApiKey } from "./key-crypto";
import { aiEnv, aiStatus, setAiKeyEnvResolver } from "./engine";
import { withAiUser } from "./usage";

const SERVER = { ANTHROPIC_API_KEY: "owner-anthropic", GEMINI_API_KEY: "owner-gemini", FASHN_API_KEY: "owner-fashn", GEMINI_TEXT_MODEL: "m" };
const keys = (e: Record<string, string | undefined>) => ({ a: e.ANTHROPIC_API_KEY, g: e.GEMINI_API_KEY ?? e.GOOGLE_API_KEY, f: e.FASHN_API_KEY });

describe("whose keys serve a call", () => {
  it("the owner on the private site gets the server keys", () => {
    expect(keys(keyEnvFor({ env: SERVER, userId: "o", isOwner: true, userKeys: {} }))).toEqual({ a: "owner-anthropic", g: "owner-gemini", f: "owner-fashn" });
  });

  it("anyone else on the private site never gets the server keys", () => {
    expect(keys(keyEnvFor({ env: SERVER, userId: "friend", isOwner: false, userKeys: {} }))).toEqual({ a: undefined, g: undefined, f: undefined });
  });

  it("on the public site nobody gets the server keys, not even the owner", () => {
    const pub = { ...SERVER, ATELIER_PUBLIC: "1" };
    expect(keys(keyEnvFor({ env: pub, userId: "o", isOwner: true, userKeys: {} }))).toEqual({ a: undefined, g: undefined, f: undefined });
    expect(serverKeysApply(pub, true)).toBe(false);
    expect(serverKeysApply(SERVER, true)).toBe(true);
    expect(serverKeysApply(SERVER, false)).toBe(false);
  });

  it("a call with no account gets no keys at all", () => {
    expect(keys(keyEnvFor({ env: SERVER, userId: null, isOwner: false, userKeys: {} }))).toEqual({ a: undefined, g: undefined, f: undefined });
  });

  it("people's own keys are used, and win over the server's for that provider", () => {
    const pub = { ...SERVER, ATELIER_PUBLIC: "1" };
    expect(keys(keyEnvFor({ env: pub, userId: "u", isOwner: false, userKeys: { gemini: "mine" } }))).toEqual({ a: undefined, g: "mine", f: undefined });
    expect(keys(keyEnvFor({ env: { ...SERVER, GOOGLE_API_KEY: "g2" }, userId: "o", isOwner: true, userKeys: { anthropic: "mine" } }))).toMatchObject({ a: "mine", g: "owner-gemini" });
  });

  it("model settings survive; only key variables are stripped", () => {
    expect(withoutKeys(SERVER)).toEqual({ GEMINI_TEXT_MODEL: "m" });
    expect(keyEnvFor({ env: SERVER, userId: "friend", isOwner: false, userKeys: {} }).GEMINI_TEXT_MODEL).toBe("m");
  });
});

describe("the engine uses the account's keys", () => {
  afterEach(() => setAiKeyEnvResolver(null));

  it("resolves keys for the user set by withAiUser, and none outside it", () => {
    setAiKeyEnvResolver((userId) => keyEnvFor({ env: SERVER, userId, isOwner: userId === "o", userKeys: userId === "u" ? { gemini: "u-key" } : {} }));
    expect(aiStatus().text).toBeNull(); // no account → nothing configured
    expect(withAiUser("friend", () => aiStatus().text)).toBeNull();
    expect(withAiUser("u", () => aiEnv().GEMINI_API_KEY)).toBe("u-key");
    expect(withAiUser("u", () => aiStatus().text)).toBe("gemini");
    expect(withAiUser("o", () => aiStatus().text)).toBe("anthropic");
  });
});

describe("saved keys are encrypted", () => {
  const SECRET = "a-test-secret-that-is-long-enough";

  it("round-trips, and fails with another secret or a tampered blob", () => {
    const blob = encryptApiKey("sk-test-1234567890abcdef", SECRET);
    expect(blob).not.toContain("sk-test");
    expect(decryptApiKey(blob, SECRET)).toBe("sk-test-1234567890abcdef");
    expect(decryptApiKey(blob, "another-secret-that-is-long-enough")).toBeNull();
    const parts = blob.split(".");
    parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith("A") ? "BB" : "AA");
    expect(decryptApiKey(parts.join("."), SECRET)).toBeNull();
    expect(encryptApiKey("same", SECRET)).not.toBe(encryptApiKey("same", SECRET)); // fresh IV each time
  });

  it("hints and validation", () => {
    expect(apiKeyHint("sk-ant-abcdefgh1234")).toBe("…1234");
    expect(validApiKey("AIzaSyD-abcdefghijklmnopqrstuvw")).toBe(true);
    expect(validApiKey("short")).toBe(false);
    expect(validApiKey("has spaces in the middle of it ok")).toBe(false);
  });
});
