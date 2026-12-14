"use client";
import { useLayoutEffect, useSyncExternalStore } from "react";
import { applyThemePref, resolveTheme, themeCookie, themeFromCookie, THEME_EVENT, type ResolvedTheme, type ThemePref } from "./theme";

const DARK_QUERY = "(prefers-color-scheme: dark)";

function subscribe(cb: () => void) {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia?.(DARK_QUERY);
  mq?.addEventListener("change", cb);
  window.addEventListener(THEME_EVENT, cb);
  return () => {
    mq?.removeEventListener("change", cb);
    window.removeEventListener(THEME_EVENT, cb);
  };
}
const getPref = (): ThemePref => themeFromCookie(document.cookie);
const getSystemDark = () => !!window.matchMedia?.(DARK_QUERY).matches;

/** The stored preference: system, light or dark. "system" on the server. */
export function useThemePref(): ThemePref {
  return useSyncExternalStore(subscribe, getPref, () => "system");
}

/** The theme actually on screen. Follows the OS live while the preference is "system". Dark on the server. */
export function useResolvedTheme(): ResolvedTheme {
  return useSyncExternalStore(subscribe, () => resolveTheme(getPref(), getSystemDark()), () => "dark");
}

/**
 * Change the theme: persist it, then crossfade the whole room from the old light to the new one (a View
 * Transition of the root, 360ms; 150ms under reduced motion). Browsers without View Transitions switch at once.
 * Nothing moves, so there is no layout shift.
 */
export function setThemePref(pref: ThemePref) {
  document.cookie = themeCookie(pref);
  const root = document.documentElement;
  const swap = () => {
    applyThemePref(pref);
    window.dispatchEvent(new Event(THEME_EVENT));
  };
  const shown = root.getAttribute("data-theme");
  const before = resolveTheme(shown === "light" || shown === "dark" ? shown : "system", getSystemDark());
  const after = resolveTheme(pref, getSystemDark());
  if (before === after || typeof document.startViewTransition !== "function") return swap();
  root.setAttribute("data-theme-fading", "");
  const t = document.startViewTransition(swap);
  void t.finished.finally(() => root.removeAttribute("data-theme-fading"));
}

/**
 * Re-applies the stored theme on mount. In development, Strict Mode's remount resets <html> attributes to the
 * ones React manages, clearing the one the inline script set. A no-op in production.
 */
export function ThemeSync() {
  useLayoutEffect(() => applyThemePref(getPref()), []);
  return null;
}
