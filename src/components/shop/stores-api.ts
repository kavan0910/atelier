"use client";
/** Client helpers for /api/shop/stores/** and /api/shop/picks/**. All throw Error(message) on failure. */
import type { StoresData } from "@/lib/stores/dto";

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "content-type": "application/json", ...init?.headers }, cache: "no-store" });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body as T;
}

export const getStores = () => call<StoresData>("/api/shop/stores");
export const setDepartment = (shopDepartment: "men" | "women" | "all") =>
  call<unknown>("/api/shop/settings", { method: "PATCH", body: JSON.stringify({ shopDepartment }) });
/** "What are you looking for?"; null clears it. Existing picks are re-ordered before this returns. */
export const setIntent = (shopIntent: string | null) =>
  call<unknown>("/api/shop/settings", { method: "PATCH", body: JSON.stringify({ shopIntent }) });
export const addFragrance = (name: string, brand: string | null) =>
  call<{ fragrances: import("@/lib/fragrance/core").FragranceEntry[] }>("/api/fragrances", { method: "POST", body: JSON.stringify({ name, brand }) });
export const removeFragrance = (id: string) =>
  call<{ fragrances: import("@/lib/fragrance/core").FragranceEntry[] }>(`/api/fragrances?id=${encodeURIComponent(id)}`, { method: "DELETE" });
export const addStore = (input: string, kind?: "clothing" | "fragrance" | "caps") => call<StoresData>("/api/shop/stores", { method: "POST", body: JSON.stringify({ input, kind }) });
export const removeStore = (id: string) => call<StoresData>(`/api/shop/stores/${encodeURIComponent(id)}`, { method: "DELETE" });
export const pauseStore = (id: string, paused: boolean) => call<StoresData>(`/api/shop/stores/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ paused }) });
export const refreshStores = (storeId?: string) =>
  call<{ started: string[]; skipped: { id: string; reason: string }[]; data: StoresData }>("/api/shop/stores/refresh", { method: "POST", body: JSON.stringify(storeId ? { storeId } : {}) });
export const pickAction = (id: string, action: "wishlist" | "dismiss" | "restore") =>
  call<{ data: StoresData; itemId?: string }>(`/api/shop/picks/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ action }) });
