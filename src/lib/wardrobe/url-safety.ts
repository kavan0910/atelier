/**
 * SSRF guards for server-side fetching of user-supplied product links.
 * Pure validation is exported separately from the DNS check so it can be unit-tested.
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export class UnsafeUrlError extends Error {}

const BLOCKED_HOSTNAMES = new Set(["localhost", "localhost.localdomain", "ip6-localhost", "ip6-loopback", "metadata.google.internal"]);
const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home", ".corp", ".intranet"];

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, o) => (acc << 8) + Number(o), 0) >>> 0;
}

function inV4Cidr(ip: string, base: string, bits: number): boolean {
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask);
}

const V4_PRIVATE: [string, number][] = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
];

/** True for loopback, private, link-local, CGNAT, multicast, reserved and documentation ranges (v4 + v6). */
export function isPrivateIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return V4_PRIVATE.some(([b, n]) => inV4Cidr(ip, b, n));
  if (v === 6) {
    const s = ip.toLowerCase().replace(/^\[|\]$/g, "");
    if (s === "::" || s === "::1") return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
    if (mapped) return isPrivateIp(mapped[1]);
    const hexMapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(s);
    if (hexMapped) {
      const hi = parseInt(hexMapped[1], 16), lo = parseInt(hexMapped[2], 16);
      return isPrivateIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    const first = parseInt(s.split(":")[0] || "0", 16);
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((first & 0xff00) === 0xff00) return true; // multicast
    if (s.startsWith("64:ff9b:") || s.startsWith("2001:db8:") || s.startsWith("2001:10:")) return true;
    return false;
  }
  return true; // not an IP at all → treat as unsafe in this context
}

/**
 * Synchronous checks: http(s) only, no credentials, standard ports, no localhost / internal names / private IP literals.
 * Returns the parsed URL. Throws UnsafeUrlError with a user-facing message.
 */
export function validateProductUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new UnsafeUrlError("That doesn't look like a valid link.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new UnsafeUrlError("Only http and https links are supported.");
  if (url.username || url.password) throw new UnsafeUrlError("Links with embedded credentials are not allowed.");
  if (url.port && !["80", "443", "8080", "8443"].includes(url.port)) throw new UnsafeUrlError("That port is not allowed.");
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) throw new UnsafeUrlError("That link has no host.");
  if (BLOCKED_HOSTNAMES.has(host) || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) {
    throw new UnsafeUrlError("Local or internal addresses are not allowed.");
  }
  if (isIP(host)) {
    if (isPrivateIp(host)) throw new UnsafeUrlError("Private network addresses are not allowed.");
  } else {
    // Bare single-label names (e.g. "router") and numeric-ish hosts like "2130706433" resolve to internal targets.
    if (!host.includes(".")) throw new UnsafeUrlError("Local or internal addresses are not allowed.");
    if (/^[0-9.]+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) throw new UnsafeUrlError("That address is not allowed.");
  }
  return url;
}

/** Resolve the hostname and reject if ANY address is private (defends against DNS pointing at internal hosts). */
export async function assertPublicHost(url: URL): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) {
    if (isPrivateIp(host)) throw new UnsafeUrlError("Private network addresses are not allowed.");
    return;
  }
  let addrs: { address: string }[];
  try {
    addrs = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new UnsafeUrlError("Couldn't find that website.");
  }
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) {
    throw new UnsafeUrlError("That link points to a private network address.");
  }
}

/** Full check: syntax + DNS. */
export async function checkUrl(raw: string): Promise<URL> {
  const url = validateProductUrl(raw);
  await assertPublicHost(url);
  return url;
}
