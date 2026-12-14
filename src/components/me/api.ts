"use client";
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import type { ClientProfile } from "./types";
import type { ProfilePatch } from "@/lib/auth/profile-schema";
import { clearRenderCache } from "@/components/portrait/render-cache";

async function json<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}

const JSON_HEADERS = { "content-type": "application/json" };

export async function patchProfile(patch: ProfilePatch): Promise<ClientProfile> {
  const r = await fetch("/api/profile", { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify(patch) });
  return (await json<{ profile: ClientProfile }>(r)).profile;
}

export async function uploadPhoto(kind: "front" | "side" | "back" | "face", file: File): Promise<ClientProfile> {
  const fd = new FormData();
  fd.set("kind", kind);
  fd.set("file", file);
  const r = await fetch("/api/profile/photos", { method: "POST", body: fd });
  return (await json<{ profile: ClientProfile }>(r)).profile;
}

export async function deletePhoto(q: { kind: "front" | "side" | "back" } | { path: string }): Promise<ClientProfile> {
  const sp = new URLSearchParams("kind" in q ? { kind: q.kind } : { path: q.path });
  const r = await fetch(`/api/profile/photos?${sp}`, { method: "DELETE" });
  return (await json<{ profile: ClientProfile }>(r)).profile;
}

export async function submitQuiz(answers: { lookId: string; liked: boolean }[]) {
  const r = await fetch("/api/profile/quiz", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ answers }) });
  return json<{ profile: ClientProfile; tasteProfile: string }>(r);
}

export async function searchCity(q: string) {
  const r = await fetch(`/api/profile/geocode?q=${encodeURIComponent(q)}`);
  return json<{ results: { name: string; lat: number; lon: number }[] }>(r);
}

/** Register a new passkey for the signed-in user. */
export async function addPasskey(): Promise<void> {
  const opts = await json<Parameters<typeof startRegistration>[0]["optionsJSON"]>(
    await fetch("/api/auth/passkey/register-options", { method: "POST" }),
  );
  const att = await startRegistration({ optionsJSON: opts });
  await json(await fetch("/api/auth/passkey/register-verify", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(att) }));
}

/** Sign in with any passkey for this site. Returns where to go next. */
export async function signInWithPasskey(next?: string): Promise<string> {
  const opts = await json<Parameters<typeof startAuthentication>[0]["optionsJSON"]>(
    await fetch("/api/auth/passkey/login-options", { method: "POST" }),
  );
  const response = await startAuthentication({ optionsJSON: opts });
  const r = await json<{ redirect: string }>(
    await fetch("/api/auth/passkey/login-verify", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ response, next }) }),
  );
  return r.redirect;
}

export async function signOut(): Promise<void> {
  await fetch("/api/auth/logout", { method: "POST", headers: JSON_HEADERS, body: "{}" });
  // Renders cached on this device belong to the person signing out.
  await clearRenderCache();
  // Hard navigation on purpose: drops the client router cache of authenticated pages.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/login");
}

/** Friendlier copy for WebAuthn errors (user cancelled, etc.). */
export function passkeyErrorMessage(e: unknown): string {
  const name = e instanceof Error ? e.name : "";
  if (name === "NotAllowedError" || name === "AbortError") return "Passkey request was cancelled.";
  if (name === "InvalidStateError") return "This device already has a passkey for Atelier.";
  if (name === "SecurityError") return "Passkeys need a secure origin (localhost or HTTPS) that matches RP_ID.";
  return e instanceof Error ? e.message : "Something went wrong with the passkey.";
}
