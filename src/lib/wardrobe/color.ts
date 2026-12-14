/** Colour helpers (client-safe). Map any hex to a coarse family for filtering. */

export const COLOR_FAMILIES = [
  { id: "black", label: "Black", swatch: "#151515" },
  { id: "white", label: "White & ivory", swatch: "#f7f3ea" },
  { id: "grey", label: "Grey", swatch: "#8d8d8d" },
  { id: "beige", label: "Beige & camel", swatch: "#cfb58f" },
  { id: "brown", label: "Brown", swatch: "#6b4428" },
  { id: "red", label: "Red & maroon", swatch: "#9e1b24" },
  { id: "orange", label: "Orange & rust", swatch: "#d06a22" },
  { id: "yellow", label: "Yellow & mustard", swatch: "#d9a821" },
  { id: "green", label: "Green", swatch: "#2f6b3b" },
  { id: "blue", label: "Blue", swatch: "#3b6fb6" },
  { id: "navy", label: "Navy", swatch: "#1d2a4a" },
  { id: "purple", label: "Purple", swatch: "#6a3d8f" },
  { id: "pink", label: "Pink", swatch: "#e79bb3" },
] as const;
export type ColorFamily = (typeof COLOR_FAMILIES)[number]["id"];

export function hexToHsl(hex: string): { h: number; s: number; l: number } | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s, l };
}

export function colorFamily(hex: string): ColorFamily | null {
  const hsl = hexToHsl(hex);
  if (!hsl) return null;
  const { h, s, l } = hsl;
  if (l < 0.14) return "black";
  if (l > 0.9 && s < 0.5) return "white";
  if (s < 0.12) return l > 0.82 ? "white" : "grey";
  if (h >= 20 && h < 50 && s < 0.55 && l > 0.55) return "beige";
  if (h >= 10 && h < 45 && l < 0.4) return "brown";
  if (h < 12 || h >= 345) return l > 0.7 ? "pink" : "red";
  if (h < 40) return "orange";
  if (h < 68) return "yellow";
  if (h < 170) return "green";
  if (h < 250) return l < 0.3 ? "navy" : "blue";
  if (h < 290) return "purple";
  return l > 0.55 ? "pink" : h > 320 ? "red" : "purple";
}
