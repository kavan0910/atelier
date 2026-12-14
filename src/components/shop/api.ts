"use client";
/** Client helpers for /api/shop/**. All throw Error(message) on failure. */
import type { BudgetSettingsDTO } from "@/lib/money/dto";

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "content-type": "application/json", ...init?.headers }, cache: "no-store" });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body as T;
}

export const patchTracking = (id: string, patch: { targetPrice?: number | null; priceTracking?: boolean }) =>
  call<{ ok: true }>(`/api/shop/items/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) });

export const purchaseItem = (id: string, body: { price: number; currency: string; date?: string }) =>
  call<{ item: unknown }>(`/api/shop/items/${encodeURIComponent(id)}/purchase`, { method: "POST", body: JSON.stringify(body) });

export type CheckResult = { ok: boolean; price?: number; currency?: string; error?: string; paused?: boolean };
export const checkPriceNow = (id: string) => call<CheckResult>(`/api/shop/items/${encodeURIComponent(id)}/check`, { method: "POST" });

export const getBudgetSettings = () => call<{ settings: BudgetSettingsDTO }>("/api/shop/settings");
export const saveBudgetSettings = (
  patch: Partial<Omit<BudgetSettingsDTO, "budgets" | "fragrance">> & { budgets?: { INR?: number | null; CAD?: number | null }; fragrance?: { monthly?: number | null; perBottle?: number | null; designer?: number | null; caps?: number | null } },
) =>
  call<{ settings: BudgetSettingsDTO }>("/api/shop/settings", { method: "PATCH", body: JSON.stringify(patch) });
