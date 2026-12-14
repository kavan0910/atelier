/** Pure colour-harmony helpers used by the heuristic composer. */
import type { Color } from "../db/schema";

export type Hsl = { h: number; s: number; l: number };

export function hexToHsl(hex: string): Hsl | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  let v = m[1];
  if (v.length === 3) v = v.split("").map((c) => c + c).join("");
  const r = parseInt(v.slice(0, 2), 16) / 255;
  const g = parseInt(v.slice(2, 4), 16) / 255;
  const b = parseInt(v.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: h * 60, s, l };
}

const NEUTRAL_NAMES =
  /black|white|ivory|cream|off.?white|ecru|beige|camel|tan|taupe|khaki|stone|sand|grey|gray|charcoal|silver|navy|denim|indigo|chambray|brown|chocolate|olive|nude/i;

export function isNeutral(c: Color): boolean {
  if (NEUTRAL_NAMES.test(c.name)) return true;
  const hsl = hexToHsl(c.hex);
  if (!hsl) return true;
  return hsl.s < 0.18 || hsl.l > 0.92 || hsl.l < 0.12;
}

/** 0..1: how much a single colour "pops" (saturation × mid-lightness), neutrals ≈ 0. */
export function boldness(c: Color): number {
  if (isNeutral(c)) return 0;
  const hsl = hexToHsl(c.hex);
  if (!hsl) return 0;
  return hsl.s * (1 - Math.abs(hsl.l - 0.5) * 1.4);
}

function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/** 0..1 compatibility of two colours. Neutrals go with everything. */
export function colorPairHarmony(x: Color, y: Color): number {
  if (isNeutral(x) || isNeutral(y)) return 1;
  const a = hexToHsl(x.hex);
  const b = hexToHsl(y.hex);
  if (!a || !b) return 0.7;
  const d = hueDistance(a.h, b.h);
  if (d <= 40) return 0.9; // tonal / analogous
  if (d >= 150) return 0.8; // complementary
  if (d >= 110) return 0.55; // split / triadic
  return 0.25; // muddy clash (e.g. orange vs pink)
}

export const primaryColor = (colors: readonly Color[]): Color | null => colors[0] ?? null;

const isPatterned = (p?: string | null) => !!p && !/^(solid|plain|none)$/i.test(p.trim());

/**
 * 0..1 harmony for a set of garments: mean pairwise harmony of primary colours,
 * penalised for more than two accent hues or more than one pattern.
 */
export function lookHarmony(items: readonly { colors: Color[]; pattern?: string | null }[]): number {
  const cols = items.map((i) => primaryColor(i.colors)).filter((c): c is Color => !!c);
  let total = 0;
  let n = 0;
  for (let i = 0; i < cols.length; i++) {
    for (let j = i + 1; j < cols.length; j++) {
      total += colorPairHarmony(cols[i], cols[j]);
      n++;
    }
  }
  let h = n ? total / n : 1;
  const accents = cols.filter((c) => !isNeutral(c)).length;
  if (accents > 2) h -= 0.15 * (accents - 2);
  const patterns = items.filter((i) => isPatterned(i.pattern)).length;
  if (patterns > 1) h -= 0.2 * (patterns - 1);
  return Math.max(0, Math.min(1, h));
}

export { isPatterned };
