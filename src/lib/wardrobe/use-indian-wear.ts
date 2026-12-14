"use client";
import { useEffect, useState } from "react";
import { INDIAN_GROUPS, indianWearState, type IndianWearState } from "./indian-wear";

const OFF: IndianWearState = indianWearState(false, 0);

/** Client read of the effective "Include Indian wear" state (setting OR 2+ owned ethnic pieces). Off until loaded. */
export function useIndianWear(): IndianWearState {
  const [state, setState] = useState<IndianWearState>(OFF);
  useEffect(() => {
    let live = true;
    Promise.all([
      fetch("/api/profile", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
      fetch(`/api/items?status=owned&group=${[...INDIAN_GROUPS].join(",")}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([p, i]: [{ profile?: { settings?: { includeIndianWear?: boolean } } } | null, { items?: unknown[] } | null]) => {
        if (live) setState(indianWearState(p?.profile?.settings?.includeIndianWear, i?.items?.length ?? 0));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return state;
}

/** Count of owned ethnic pieces, for the Me toggle's help line. */
export async function fetchEthnicOwnedCount(): Promise<number> {
  try {
    const r = await fetch(`/api/items?status=owned&group=${[...INDIAN_GROUPS].join(",")}`, { cache: "no-store" });
    if (!r.ok) return 0;
    return (((await r.json()) as { items?: unknown[] }).items ?? []).length;
  } catch {
    return 0;
  }
}
