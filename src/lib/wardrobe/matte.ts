/**
 * Pure alpha-mask helpers for garment cutouts (no I/O; tested with synthetic images).
 *
 *   matteFromPlainBackground(rgba, w, h, bg)  // AI clean-up renders: flood-fill the flat background from the
 *                                             // edges, soft alpha on the boundary, colour un-mixed from the bg
 *   cleanAlpha(rgba, w, h)                    // any cutout: keep the garment, drop stray fragments (hanger bits,
 *                                             // bed-sheet scraps), fill pinholes; returns the garment's bounds
 */

export type Rgb = readonly [number, number, number];
export type Box = { left: number; top: number; width: number; height: number };

/** Background distance below which a pixel is pure background (alpha 0); the soft band above it is this wide. */
const MATTE_LO_MIN = 10;
const MATTE_LO_MAX = 40;
const MATTE_BAND = 30;

const distAt = (px: Uint8Array | Buffer, i: number, bg: Rgb) =>
  Math.max(Math.abs(px[i] - bg[0]), Math.abs(px[i + 1] - bg[1]), Math.abs(px[i + 2] - bg[2]));

/**
 * Turn an image shot on one flat background colour into a cutout. Only background connected to the image border is
 * removed, so garment areas that happen to match the background (a white button, a light lining) survive. Pixels
 * near the boundary get partial alpha and have the background colour un-mixed, so there's no light/dark fringe.
 * Mutates and returns `rgba` (4 channels).
 */
/**
 * The background as rendered: the median colour of the image border, and how much it varies (95th percentile of
 * border distances from that median). Renders asked for "pure white" come back as off-white gradients.
 */
export function estimateBorder(rgba: Buffer, w: number, h: number): { bg: Rgb; noise: number } {
  const idx: number[] = [];
  const step = Math.max(1, Math.floor((w + h) / 400));
  for (let x = 0; x < w; x += step) idx.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y += step) idx.push(y * w, y * w + w - 1);
  const med = (c: number) => {
    const v = idx.map((p) => rgba[p * 4 + c]).sort((a, b) => a - b);
    return v[v.length >> 1];
  };
  const bg: Rgb = [med(0), med(1), med(2)];
  const d = idx.map((p) => distAt(rgba, p * 4, bg)).sort((a, b) => a - b);
  return { bg, noise: d[Math.floor(d.length * 0.95)] ?? 0 };
}

export function matteFromPlainBackground(rgba: Buffer, w: number, h: number, hint?: Rgb): Buffer {
  const est = estimateBorder(rgba, w, h);
  // Trust the measured border unless it's far from what we asked for (garment touching most of the edge).
  const bg = hint && distAt(Buffer.from([...est.bg, 0]), 0, hint) > 60 ? hint : est.bg;
  const MATTE_LO = Math.min(MATTE_LO_MAX, Math.max(MATTE_LO_MIN, est.noise + 6));
  const MATTE_HI = MATTE_LO + MATTE_BAND;
  const n = w * h;
  const region = new Uint8Array(n); // 1 = background reached from the border
  const queue = new Int32Array(n);
  let head = 0, tail = 0;
  const seed = (p: number) => {
    if (!region[p] && distAt(rgba, p * 4, bg) < MATTE_HI) {
      region[p] = 1;
      queue[tail++] = p;
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x);
    seed((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + w - 1);
  }
  const drain = (visit: (p: number) => void) => {
    while (head < tail) {
      const p = queue[head++];
      const x = p % w;
      if (x > 0) visit(p - 1);
      if (x < w - 1) visit(p + 1);
      if (p >= w) visit(p - w);
      if (p < n - w) visit(p + w);
    }
  };
  drain(seed);

  // Shadow pass. Renders often add a soft grey drop shadow despite being asked not to. When the garment is clearly
  // coloured, neutral pixels a little darker than the background that touch the background are shadow, not garment.
  // Skipped for neutral garments (grey, black, white), where the same test would eat into the garment itself.
  const shadow = new Uint8Array(n);
  const chroma = (i: number) => Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) - Math.min(rgba[i], rgba[i + 1], rgba[i + 2]);
  const luma = (i: number) => 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  const garmentChroma: number[] = [];
  for (let p = 0; p < n; p += 7) if (!region[p]) garmentChroma.push(chroma(p * 4));
  garmentChroma.sort((a, b) => a - b);
  const bgL = 0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2];
  const isShadow = (i: number) => chroma(i) < 14 && luma(i) <= bgL + 4 && luma(i) >= bgL - 90;
  const shadowPass = (garmentChroma[garmentChroma.length >> 1] ?? 0) > 28;
  if (shadowPass) {
    head = 0;
    tail = 0;
    for (let p = 0; p < n; p++) if (region[p]) queue[tail++] = p;
    drain((q) => {
      if (!region[q] && isShadow(q * 4)) {
        region[q] = 1;
        shadow[q] = 1;
        queue[tail++] = q;
      }
    });
  }

  for (let p = 0; p < n; p++) {
    const i = p * 4;
    if (!region[p]) {
      rgba[i + 3] = 255;
      continue;
    }
    // Shadow pixels, including those in the soft band the first pass would have kept partly opaque.
    if (shadow[p] || (shadowPass && isShadow(i))) {
      rgba[i + 3] = 0;
      continue;
    }
    const d = distAt(rgba, i, bg);
    const a = d <= MATTE_LO ? 0 : (d - MATTE_LO) / (MATTE_HI - MATTE_LO);
    rgba[i + 3] = Math.round(a * 255);
    if (a > 0 && a < 1) {
      for (let c = 0; c < 3; c++) rgba[i + c] = Math.max(0, Math.min(255, Math.round((rgba[i + c] - (1 - a) * bg[c]) / a)));
    }
  }
  return rgba;
}

/**
 * Tidy a cutout's alpha in place: keep the largest opaque blob plus any blob at least `keepRatio` of its size (a pair
 * of shoes, two earrings), clear everything else, and fill small enclosed holes. Returns the bounding box of what is
 * left (null when nothing is opaque).
 */
export function cleanAlpha(rgba: Buffer, w: number, h: number, opts: { keepRatio?: number; holeRatio?: number } = {}): Box | null {
  const keepRatio = opts.keepRatio ?? 0.2;
  const holeRatio = opts.holeRatio ?? 0.004;
  const n = w * h;
  const solid = (p: number) => rgba[p * 4 + 3] >= 128;
  const label = new Int32Array(n); // 0 = unlabelled
  const sizes: number[] = [0];
  const queue = new Int32Array(n);

  const flood = (start: number, id: number, match: (p: number) => boolean): number => {
    let head = 0, tail = 0, size = 0;
    label[start] = id;
    queue[tail++] = start;
    while (head < tail) {
      const p = queue[head++];
      size++;
      const x = p % w;
      const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < n - w ? p + w : -1];
      for (const q of nb) {
        if (q >= 0 && !label[q] && match(q)) {
          label[q] = id;
          queue[tail++] = q;
        }
      }
    }
    return size;
  };

  // 1) opaque components
  for (let p = 0; p < n; p++) if (!label[p] && solid(p)) sizes.push(flood(p, sizes.length, solid));
  if (sizes.length === 1) return null;
  const biggest = Math.max(...sizes);
  const keep = sizes.map((s) => s >= biggest * keepRatio);
  for (let p = 0; p < n; p++) {
    const id = label[p];
    if (id > 0 && !keep[id]) rgba[p * 4 + 3] = 0;
  }

  // 2) holes: transparent components that don't touch the border and are small relative to the image
  const holeLabel = new Int32Array(n);
  const clear = (p: number) => rgba[p * 4 + 3] < 128;
  let hid = 0;
  for (let p = 0; p < n; p++) {
    if (holeLabel[p] || !clear(p)) continue;
    hid++;
    let head = 0, tail = 0, touches = false;
    const members: number[] = [];
    holeLabel[p] = hid;
    queue[tail++] = p;
    while (head < tail) {
      const q = queue[head++];
      members.push(q);
      const x = q % w, y = (q / w) | 0;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touches = true;
      const nb = [x > 0 ? q - 1 : -1, x < w - 1 ? q + 1 : -1, q >= w ? q - w : -1, q < n - w ? q + w : -1];
      for (const r of nb) {
        if (r >= 0 && !holeLabel[r] && clear(r)) {
          holeLabel[r] = hid;
          queue[tail++] = r;
        }
      }
    }
    if (!touches && members.length <= n * holeRatio) for (const q of members) rgba[q * 4 + 3] = 255;
  }

  // 3) bounds of what is left
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rgba[(y * w + x) * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return maxX < 0 ? null : { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** Grow a box by `pad` (fraction of its longer side), clamped to the image. */
export function padBox(b: Box, w: number, h: number, pad = 0.04): Box {
  const m = Math.round(Math.max(b.width, b.height) * pad);
  const left = Math.max(0, b.left - m), top = Math.max(0, b.top - m);
  return { left, top, width: Math.min(w, b.left + b.width + m) - left, height: Math.min(h, b.top + b.height + m) - top };
}

/** Pick a render background that contrasts with the garment: white unless the garment itself is very light. */
export function contrastBackground(meanLuma: number, meanSaturation: number): { rgb: Rgb; css: string; name: string } {
  return meanLuma > 185 && meanSaturation < 0.18
    ? { rgb: [26, 26, 26], css: "#1A1A1A", name: "flat charcoal (#1A1A1A)" }
    : { rgb: [255, 255, 255], css: "#FFFFFF", name: "pure white (#FFFFFF)" };
}

// ───────────── chroma key ─────────────

/**
 * A chroma-key render background. White and charcoal backgrounds fail on garments that share that colour (a white or
 * half-white tee vanishes into a white background), so clean-up renders on a saturated key colour no garment
 * fabric is likely to be: green, or magenta when the garment itself is green.
 */
export type ChromaKey = { key: "green" | "magenta"; rgb: Rgb; css: string; name: string };
export const GREEN_KEY: ChromaKey = { key: "green", rgb: [0, 177, 64], css: "#00B140", name: "pure chroma-key green (#00B140), like a film green screen" };
export const MAGENTA_KEY: ChromaKey = { key: "magenta", rgb: [255, 0, 255], css: "#FF00FF", name: "pure chroma-key magenta (#FF00FF)" };

/** Green unless a good part of the garment is green (then magenta). `greenShare`: fraction of clearly green pixels. */
export function chooseKey(greenShare: number): ChromaKey {
  return greenShare > 0.12 ? MAGENTA_KEY : GREEN_KEY;
}

/** Fraction (0..1) of clearly green pixels (hue 70–170°, saturated, not too dark) in RGB(A) pixel data. */
export function greenShare(px: Uint8Array | Buffer, channels: 3 | 4): number {
  let g = 0, n = 0;
  for (let i = 0; i < px.length; i += channels) {
    const r = px[i], gr = px[i + 1], b = px[i + 2];
    const mx = Math.max(r, gr, b), mn = Math.min(r, gr, b);
    n++;
    if (mx < 40 || mx - mn < 0.25 * mx || mx !== gr) continue;
    const hue = 60 * ((b - r) / (mx - mn)) + 120;
    if (hue >= 70 && hue <= 170) g++;
  }
  return n ? g / n : 0;
}

/**
 * How key-coloured a pixel is, independent of brightness (so a shadow cast on the key still counts as key):
 * green: (g − max(r,b)) / max(r,g,b); magenta: (min(r,b) − g) / max(r,g,b). White, grey and black fabric score ~0.
 */
function keyness(px: Uint8Array | Buffer, i: number, key: ChromaKey["key"]): number {
  const r = px[i], g = px[i + 1], b = px[i + 2];
  const mx = Math.max(r, g, b, 24);
  return key === "green" ? (g - Math.max(r, b)) / mx : (Math.min(r, b) - g) / mx;
}

/**
 * Cut a garment out of a chroma-key render. Background = key-coloured pixels connected to the image border (shadows
 * included, since keyness ignores brightness); soft alpha across a narrow band; key colour spill removed from the
 * edge pixels. Returns null when the border isn't actually key-coloured (the model ignored the background), so the
 * caller can fall back to the plain-background matte. Mutates `rgba`.
 */
export function matteFromChromaKey(rgba: Buffer, w: number, h: number, key: ChromaKey): Buffer | null {
  const n = w * h;
  // Measured key strength of the border.
  const border: number[] = [];
  const step = Math.max(1, Math.floor((w + h) / 400));
  for (let x = 0; x < w; x += step) border.push(keyness(rgba, x * 4, key.key), keyness(rgba, ((h - 1) * w + x) * 4, key.key));
  for (let y = 0; y < h; y += step) border.push(keyness(rgba, y * w * 4, key.key), keyness(rgba, (y * w + w - 1) * 4, key.key));
  border.sort((a, b) => a - b);
  const K = border[border.length >> 1] ?? 0;
  if (K < 0.3) return null;
  const HI = K * 0.55; // at or above: background
  const LO = K * 0.22; // at or below: garment; soft in between

  const region = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0, tail = 0;
  const seed = (p: number) => {
    if (!region[p] && keyness(rgba, p * 4, key.key) > LO) {
      region[p] = 1;
      queue[tail++] = p;
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x);
    seed((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + w - 1);
  }
  while (head < tail) {
    const p = queue[head++];
    const x = p % w;
    if (x > 0) seed(p - 1);
    if (x < w - 1) seed(p + 1);
    if (p >= w) seed(p - w);
    if (p < n - w) seed(p + w);
  }

  const despill = (i: number) => {
    if (key.key === "green") rgba[i + 1] = Math.min(rgba[i + 1], Math.max(rgba[i], rgba[i + 2]));
    else {
      // Magenta spill raises red and blue together: pull both down so neither shared excess exceeds green.
      const d = Math.min(rgba[i], rgba[i + 2]) - rgba[i + 1];
      if (d > 0) {
        rgba[i] -= d;
        rgba[i + 2] -= d;
      }
    }
  };
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    if (!region[p]) {
      rgba[i + 3] = 255;
      continue;
    }
    const k = keyness(rgba, i, key.key);
    const a = k >= HI ? 0 : (HI - k) / (HI - LO);
    rgba[i + 3] = Math.round(Math.max(0, Math.min(1, a)) * 255);
    if (a > 0) despill(i);
  }
  // Opaque pixels right next to the background pick up spill too.
  for (let p = 0; p < n; p++) {
    if (region[p]) continue;
    const x = p % w;
    if ((x > 0 && region[p - 1]) || (x < w - 1 && region[p + 1]) || (p >= w && region[p - w]) || (p < n - w && region[p + w])) despill(p * 4);
  }
  return rgba;
}
