/**
 * Browser side of the render cache in /sw.js: portrait and try-on frames are kept on the device (cache-first, LRU
 * capped at 80 MB) so a look you've already seen turns instantly, even offline. Cleared on sign-out.
 */
export const RENDER_CACHE = "atelier-renders-v1";

let registering: Promise<unknown> | null = null;

/** Register /sw.js (the same worker Web Push uses). Best effort; a no-op where service workers aren't available. */
export function registerRenderCache(): void {
  if (registering || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  // Localhost over plain http is a secure context; other plain-http hosts can't register a worker.
  if (typeof window !== "undefined" && !window.isSecureContext) return;
  registering = navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => null);
}

/** Forget every cached render on this device (sign-out). Never throws. */
export async function clearRenderCache(): Promise<void> {
  try {
    if (typeof caches !== "undefined") await caches.delete(RENDER_CACHE);
    const reg = typeof navigator !== "undefined" && "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration("/") : null;
    reg?.active?.postMessage({ type: "atelier:clear-renders" });
  } catch {
    /* nothing cached, or storage blocked */
  }
}
