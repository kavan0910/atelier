import "server-only";
import { headers } from "next/headers";
import { expectedOrigins } from "./constants";

/** True when the request arrived over HTTPS (directly, via Tailscale serve, or a reverse proxy). */
export async function isSecureRequest(): Promise<boolean> {
  const h = await headers();
  const proto = h.get("x-forwarded-proto")?.split(",")[0].trim();
  if (proto) return proto === "https";
  const host = h.get("host");
  const match = expectedOrigins().find((o) => host && new URL(o).host === host);
  return match ? match.startsWith("https:") : false;
}

export async function requestHost(): Promise<string | null> {
  const h = await headers();
  return h.get("x-forwarded-host") ?? h.get("host");
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip") || "local";
}

/**
 * CSRF defence for state-changing JSON endpoints: the Origin header (when present) must be one of
 * ours or match the Host. SameSite=Lax cookies already block most cross-site posts.
 */
export async function sameOrigin(): Promise<boolean> {
  const h = await headers();
  const origin = h.get("origin");
  if (!origin) return true;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  try {
    return expectedOrigins().includes(origin) || new URL(origin).host === host;
  } catch {
    return false;
  }
}
