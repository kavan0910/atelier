/**
 * Theme: the graphite studio (dark) or the white studio (light). docs/DESIGN.md "Two lights".
 *
 * The preference is "system" (default, follows prefers-color-scheme), "light" or "dark". It is stored in a
 * cookie so the inline script in the root layout can apply it before first paint without making every route
 * dynamic (cacheComponents). The cookie is per browser: the profile settings type lives in src/lib and has no
 * theme field yet.
 *
 * `<html data-theme="light|dark">` is set only for an explicit choice. With no attribute the CSS media query
 * decides, so "system" follows the OS live with no script.
 */
export type ThemePref = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const THEME_COOKIE = "atelier-theme";
export const THEME_EVENT = "atelier:theme";
/** The browser chrome colour for each room (`--canvas`). Keep in sync with globals.css. */
export const THEME_COLOR: Record<ResolvedTheme, string> = { dark: "#131416", light: "#f3f4f6" };

export function parseThemePref(v: string | null | undefined): ThemePref {
  return v === "light" || v === "dark" ? v : "system";
}

/** Read the preference from a `document.cookie` string. */
export function themeFromCookie(cookie: string): ThemePref {
  const m = cookie.match(new RegExp(`(?:^|;\\s*)${THEME_COOKIE}=([^;]*)`));
  return parseThemePref(m ? decodeURIComponent(m[1]) : null);
}

export function resolveTheme(pref: ThemePref, systemDark: boolean): ResolvedTheme {
  return pref === "system" ? (systemDark ? "dark" : "light") : pref;
}

/** The cookie that stores the preference: one year, whole site. "system" clears it. */
export function themeCookie(pref: ThemePref): string {
  return pref === "system"
    ? `${THEME_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`
    : `${THEME_COOKIE}=${pref}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

/**
 * Runs synchronously in <head> while the HTML parses, before first paint: sets data-theme for an explicit choice.
 * It adds no nodes to <head> (React owns it during hydration); ThemeSync sets the browser chrome colour after.
 */
export const THEME_SCRIPT = `(function(){try{var m=document.cookie.match(/(?:^|;\\s*)${THEME_COOKIE}=(light|dark)/);if(m)document.documentElement.setAttribute("data-theme",m[1])}catch(_){}})()`;

/**
 * Apply a preference to the live document: the attribute and the browser chrome colour. No animation, no
 * persistence. Next renders a theme-color pair keyed on prefers-color-scheme; an explicit choice sets both to the
 * chosen room so whichever the browser picks is right. Only attributes change, never <head>'s children.
 */
export function applyThemePref(pref: ThemePref, doc: Document = document) {
  const root = doc.documentElement;
  if (pref === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", pref);
  doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    const own: ResolvedTheme = (m.media || "").includes("dark") ? "dark" : "light";
    m.content = THEME_COLOR[pref === "system" ? own : pref];
  });
}
