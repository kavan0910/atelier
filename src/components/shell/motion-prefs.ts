"use client";
import { useSyncExternalStore } from "react";

function mediaStore(query: string) {
  return {
    subscribe(cb: () => void) {
      if (typeof window === "undefined" || !window.matchMedia) return () => {};
      const mq = window.matchMedia(query);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    get() {
      return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(query).matches;
    },
  };
}
const reduced = mediaStore("(prefers-reduced-motion: reduce)");
const coarse = mediaStore("(pointer: coarse)");

/** True when the user asked the OS for reduced motion. SSR-safe (false on the server). */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(reduced.subscribe, reduced.get, () => false);
}

/** True on touch-first devices (phones/tablets). */
export function useCoarsePointer(): boolean {
  return useSyncExternalStore(coarse.subscribe, coarse.get, () => false);
}

/** Heuristic for weak devices / data saver. Pure read, call on the client only. */
export function detectLowPower(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return true;
  if (typeof nav.deviceMemory === "number" && nav.deviceMemory <= 3) return true;
  if (typeof nav.hardwareConcurrency === "number" && nav.hardwareConcurrency <= 3) return true;
  return false;
}

const noop = () => () => {};
/** SSR-safe hook wrapper around detectLowPower(). */
export function useLowPower(): boolean {
  return useSyncExternalStore(noop, detectLowPower, () => false);
}
