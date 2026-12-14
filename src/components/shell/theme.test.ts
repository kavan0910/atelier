import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseThemePref, resolveTheme, themeCookie, themeFromCookie, THEME_COLOR, THEME_SCRIPT } from "./theme";

const css = readFileSync(path.resolve(import.meta.dirname, "../../app/globals.css"), "utf8");

/** The declarations inside the first block whose selector text matches. */
function block(selector: RegExp): Record<string, string> {
  const m = css.match(new RegExp(`${selector.source}\\s*\\{([^}]*)\\}`));
  if (!m) throw new Error(`no block for ${selector}`);
  const body = m[1].replace(/\/\*[\s\S]*?\*\//g, "");
  const out: Record<string, string> = {};
  for (const d of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[d[1]] = d[2].trim().replace(/\s+/g, " ");
  return out;
}
const dark = block(/:root,\s*\[data-theme="dark"\]/);
const light = block(/\n\[data-theme="light"\]/);
const system = block(/:root:not\(\[data-theme="dark"\]\)/);
/** Shared block: derived tokens and the deprecated dressing-room aliases (`--room: var(--canvas)`). */
const aliases = block(/\n:root,\s*\[data-theme\]/);

/** Resolve `var(--x)` chains against a theme, so old names can be checked like new ones. */
const resolve = (t: Record<string, string>, name: string): string => {
  const v = t[name] ?? aliases[name];
  if (v === undefined) throw new Error(`undefined token ${name}`);
  const m = v.match(/^var\((--[\w-]+)\)$/);
  return m ? resolve(t, m[1]) : v;
};

// WCAG relative luminance and contrast.
const lum = (hex: string) => {
  const c = hex.replace("#", "").match(/../g)!.map((x) => parseInt(x, 16) / 255);
  const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const SURFACES = ["--canvas", "--surface", "--surface-2"] as const;
/** DESIGN.md contrast rules, the same for both themes: [foreground, background, minimum]. */
const RULES: [string, string, number][] = [
  ["--ink", "--canvas", 12],
  ["--ink", "--surface-2", 10],
  ["--ink-2", "--canvas", 7],
  ["--ink-2", "--surface-2", 6],
  ...SURFACES.flatMap((bg): [string, string, number][] => [
    ["--ink-3", bg, 4.5],
    ["--primary", bg, 4.5],
    ["--primary-hover", bg, 4.5],
    ["--ok", bg, 4.5],
    ["--warn", bg, 4.5],
    ["--danger", bg, 4.5],
    // Control borders (inputs, secondary buttons, chips): non-text contrast.
    ["--control", bg, 3],
  ]),
  // Text sits on the studio sweep too (HUD labels, captions), top to floor.
  ...(["--stage-top", "--stage-mid", "--stage-floor"] as const).flatMap((bg): [string, string, number][] => [
    ["--ink", bg, 7],
    ["--ink-3", bg, 4.5],
    ["--control", bg, 3],
  ]),
  ["--on-primary", "--primary", 7],
  ["--on-primary", "--primary-hover", 4.5],
  ["--on-inverse", "--inverse", 7],
  // Deprecated names keep working for unmigrated screens.
  ["--ivory-3", "--room", 4.5],
  ["--on-brass", "--brass", 7],
  ["--on-paper", "--paper", 7],
  ["--on-paper-2", "--paper", 4.5],
  ["--on-velvet", "--velvet", 7],
  ["--rod", "--room", 3],
  ["--oak", "--room", 3],
];

/** HSL hue (0-360) and saturation (0-1) of a hex colour. */
const hueSat = (hex: string) => {
  const [r, g, b] = hex.replace("#", "").match(/../g)!.map((x) => parseInt(x, 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s };
};

describe("theme tokens", () => {
  it("defines every dark token for light, and the system block matches the explicit light block", () => {
    expect(Object.keys(light).sort()).toEqual(expect.arrayContaining(Object.keys(dark).filter((k) => k !== "--spot-floor").sort()));
    expect(system).toEqual(light);
  });

  it("keeps every dressing-room name mapped to a studio token", () => {
    for (const old of ["--room", "--wall", "--wall-2", "--seam", "--seam-strong", "--ivory", "--ivory-2", "--ivory-3", "--brass", "--brass-2", "--brass-line", "--on-brass", "--rod", "--oak"]) {
      expect(aliases[old], old).toMatch(/^var\(--[\w-]+\)$/);
      for (const t of [dark, light]) expect(resolve(t, old)).toMatch(/^(#[0-9a-f]{6}|rgb\(.+\))$/);
    }
  });

  it.each([
    ["dark", dark],
    ["light", light],
  ] as const)("%s meets the DESIGN.md contrast rules", (_, t) => {
    for (const [fg, bg, min] of RULES) {
      const ratio = contrast(resolve(t, fg), resolve(t, bg));
      expect({ pair: `${fg} on ${bg}`, ok: ratio >= min }).toEqual({ pair: `${fg} on ${bg}`, ok: true });
    }
  });

  it.each([
    ["dark", dark],
    ["light", light],
  ] as const)("%s keeps the studio neutral: no hue accent, no gold, felt or manila", (_, t) => {
    // DESIGN.md: the clothes and the person are the only colour. Surfaces, the stage, ink and the primary action
    // are near-neutral greys (a hint of cool is allowed); only status colours carry hue.
    for (const k of ["--canvas", "--surface", "--surface-2", "--stage-top", "--stage-mid", "--stage-floor", "--ink", "--ink-2", "--ink-3", "--control", "--primary", "--primary-hover", "--on-primary", "--inverse", "--paper", "--velvet", "--light"]) {
      const { h, s } = hueSat(resolve(t, k));
      const warm = (h < 70 || h > 330) && s > 0.08;
      expect({ token: k, neutral: s <= 0.16 && !warm }).toEqual({ token: k, neutral: true });
    }
  });

  it("keeps the browser chrome colour in sync with --canvas", () => {
    expect(THEME_COLOR.dark).toBe(dark["--canvas"]);
    expect(THEME_COLOR.light).toBe(light["--canvas"]);
  });
});

describe("theme preference", () => {
  it("parses and resolves", () => {
    expect(parseThemePref("light")).toBe("light");
    expect(parseThemePref("blue")).toBe("system");
    expect(parseThemePref(undefined)).toBe("system");
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
  });

  it("round-trips through the cookie", () => {
    expect(themeFromCookie("a=1; atelier-theme=dark; b=2")).toBe("dark");
    expect(themeFromCookie("atelier-theme=light")).toBe("light");
    expect(themeFromCookie("xatelier-theme=dark")).toBe("system");
    expect(themeFromCookie("")).toBe("system");
    expect(themeCookie("dark")).toMatch(/^atelier-theme=dark; Path=\/; Max-Age=31536000/);
    expect(themeCookie("system")).toMatch(/Max-Age=0/);
  });

  it("ships a parseable head script", () => {
    expect(() => new Function(THEME_SCRIPT)).not.toThrow();
  });
});
