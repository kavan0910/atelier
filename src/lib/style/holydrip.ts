/**
 * The Holy Drip style guide: the rules the Instagram account @holydrip.club repeats across its posts (celebrity
 * outfit breakdowns, colour-by-skin-tone analyses, fit and height hacks), paraphrased, and personalised from the
 * owner's profile (skin undertone from their skin-tone swatch, build from their measurements). Pure: no I/O.
 *
 *   styleGuide(profile)      // palette, fit tips, rules, outfit formulas, pairing cheats, shoe rotation
 *   tasteFromGuide(guide)    // ≤1,200-char taste profile for the stylist and Shop (wording safe for tasteWords)
 */
import type { BodyFrame, Measurements } from "@/lib/db/schema";

export const HOLYDRIP_SOURCE = {
  handle: "@holydrip.club",
  url: "https://www.instagram.com/holydrip.club/",
  note: "Paraphrased from 132 posts (Jan–Nov 2026). Not affiliated.",
} as const;

export type Undertone = "warm" | "cool" | "neutral";
export type Swatch = { name: string; hex: string };

/** Undertone from a skin-tone swatch: golden/olive (hue ~18–45°) reads warm, pink/red (<12° or >330°) cool. */
export function undertoneOf(hex: string | null | undefined): Undertone | null {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? "");
  if (!m) return null;
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d < 0.04) return "neutral";
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const sat = d / max;
  if (h >= 18 && h <= 45 && sat > 0.25) return "warm";
  if (h < 12 || h > 330) return "cool";
  return "neutral";
}

export const PALETTES: Record<Undertone, { label: string; neutrals: Swatch[]; accents: Swatch[]; avoid: Swatch[]; note: string }> = {
  warm: {
    label: "Warm undertone",
    neutrals: [
      { name: "warm cream", hex: "#F0E2C8" },
      { name: "ivory / stone", hex: "#E6DCC6" },
      { name: "sand", hex: "#C8B08A" },
      { name: "warm charcoal", hex: "#3D3530" },
      { name: "black", hex: "#141414" },
      { name: "espresso", hex: "#2C1A14" },
      { name: "dark olive", hex: "#4A5240" },
      { name: "navy", hex: "#242D4A" },
    ],
    accents: [
      { name: "burgundy / oxblood", hex: "#5B1A24" },
      { name: "deep forest", hex: "#1F4A33" },
      { name: "deep teal", hex: "#1D5257" },
      { name: "rust", hex: "#9A4A2A" },
      { name: "mustard", hex: "#C9971C" },
    ],
    avoid: [
      { name: "stark white", hex: "#FFFFFF" },
      { name: "cool light grey", hex: "#BFC4C9" },
      { name: "icy blue", hex: "#BFDFF5" },
      { name: "lavender", hex: "#C9B8E0" },
      { name: "neon", hex: "#39FF14" },
    ],
    note: "Pick the warmer, richer version of every colour: mustard over neon yellow, burgundy over bright red, navy or teal over icy blue, chocolate over dull brown, olive over mint, warm grey over cool grey. Ivory or ecru instead of optic white.",
  },
  cool: {
    label: "Cool undertone",
    neutrals: [
      { name: "true black", hex: "#0E0E10" },
      { name: "charcoal", hex: "#36383C" },
      { name: "gunmetal", hex: "#4A4F55" },
      { name: "slate grey", hex: "#6B7480" },
      { name: "cool greige", hex: "#B9B4AD" },
      { name: "soft white", hex: "#F4F3EF" },
      { name: "midnight navy", hex: "#1C2440" },
    ],
    accents: [
      { name: "cobalt", hex: "#2450A8" },
      { name: "emerald", hex: "#0F6B4F" },
      { name: "oxblood", hex: "#5A1420" },
      { name: "deep magenta", hex: "#8A1E5A" },
      { name: "deep violet", hex: "#4B2A7A" },
    ],
    avoid: [
      { name: "camel", hex: "#C19A6B" },
      { name: "rust", hex: "#A4471E" },
      { name: "mustard", hex: "#C9971C" },
      { name: "peach", hex: "#F0B48F" },
      { name: "bright orange", hex: "#F07A1A" },
    ],
    note: "Cool, clear colours suit you. Earthy autumn shades (camel, rust, mustard) are someone else's cheat code.",
  },
  neutral: {
    label: "Neutral undertone",
    neutrals: [
      { name: "black", hex: "#141414" },
      { name: "charcoal", hex: "#3A3B3E" },
      { name: "navy", hex: "#1F2A44" },
      { name: "stone", hex: "#D8D0C2" },
      { name: "olive", hex: "#5B5E2E" },
      { name: "ivory", hex: "#F2EBDD" },
    ],
    accents: [
      { name: "burgundy", hex: "#6D1A2A" },
      { name: "forest", hex: "#2F6B3B" },
      { name: "teal", hex: "#1F6F6F" },
      { name: "dusty blue", hex: "#6F8FB0" },
    ],
    avoid: [{ name: "neon", hex: "#39FF14" }],
    note: "Most colours work; keep to one accent and stay away from extremes (neon, very icy pastels).",
  },
};

export type Tip = { title: string; body: string };

/** Fit advice that applies to this build, from the account's broad-men, short-men, softer-middle and lean posts. */
export function fitTips(m: Measurements, frame: BodyFrame): Tip[] {
  const tips: Tip[] = [
    { title: "Skim, don't cling or swamp", body: "Oversized looks sloppy, tight looks squeezed. Straight or regular fits in heavier fabrics (heavyweight cotton, denim, wool) that skim the body." },
    { title: "No skinny anything", body: "Straight, relaxed-straight or single-pleat trousers, mid to high rise, hemmed to just touch the shoe. Stacked hems make you look shorter." },
  ];
  const h = m.heightCm, shoulder = m.shoulderCm, chest = m.chestCm, waist = m.waistCm, thigh = m.thighCm, kg = m.weightKg;
  if (h != null && h <= 178) {
    tips.push({ title: "Height", body: "One colour top to bottom, shoes matched to the trousers, jackets that end at the hip, a chelsea with a small heel, and the 1/3 rule: tuck in or wear a boxy top that ends at the waistband, so the legs read as two thirds." });
  }
  const broad = (shoulder != null && shoulder >= 48) || (chest != null && chest >= 100 && frame !== "feminine");
  if (broad) {
    tips.push({ title: "Broad frame", body: "Let your body bring the structure and your clothes bring softness: open necklines (polos, henleys, open collars), relaxed fits, fewer bulky layers. Monochrome gives one clean line from shoulder to shoe; busy prints look chaotic on a big frame." });
  }
  if (waist != null && chest != null && waist / chest >= 0.88) {
    tips.push({ title: "Softer middle", body: "Skip long untucked hems over low-rise pants: wear high-rise trousers with either a full tuck and a belt (best in a dark outfit) or a boxy top that ends at the waistband. Vertical stripes, never horizontal; darker colours below; an open overshirt or a structured coat draws a long vertical line." });
  }
  if (thigh != null && thigh >= 60) {
    tips.push({ title: "Strong thighs", body: "Don't just size up when trousers are tight at the thigh; choose a straight or relaxed-straight cut for one clean line from waist to knee to ankle." });
  }
  if (h != null && kg != null && kg / (h / 100) ** 2 < 20) {
    tips.push({ title: "Lean frame", body: "Linen and textured fabrics add fullness up top; layer (a tee under an open shirt) and add volume at the leg with relaxed or wide trousers." });
  }
  return tips;
}

export const RULES: Tip[] = [
  { title: "Neutral base + one accent", body: "One decisive accent colour (10–20% of the outfit), ideally on the outer layer and echoed in the shoe or bag. Never more than two colours." },
  { title: "Monochrome for height and presence", body: "One colour head to toe draws a single line from collar to shoe." },
  { title: "No skinny fits", body: "Straight, relaxed-straight, wide or pleated. Mid to high rise." },
  { title: "Fix the hem", body: "No stacking at the ankle: a clean fall that frames the shoe. Get trousers altered." },
  { title: "Skim, don't cling", body: "Heavier fabrics that skim the body; polos, overshirts and jackets instead of tight tees or lazy hoodies." },
  { title: "Control where the top ends", body: "Tuck with a belt, French tuck, or a boxy top ending at the waist. A tee ending mid-hip cuts your height in half." },
  { title: "Dress for your undertone", body: "Warm skin: warm, rich shades. Cool skin: clear, cool shades. Keep the big pieces at the same colour temperature." },
  { title: "Jackets end at the hip; overshirts worn open", body: "Bomber, trucker, harrington, chore coat. A structured long coat for winter." },
  { title: "Shoes and socks do the work", body: "Four shoes: a terrace sneaker, a dressy shoe, a chelsea boot and a loafer. Match socks to the shoe, not the trousers." },
  { title: "Style, don't just wear", body: "Two or three small finishing touches (watch, sunglasses, a bag). Subtle detail, no logos, no loud prints." },
];

export const FORMULAS: { occasion: string; outfit: string }[] = [
  { occasion: "Winter, daily", outfit: "Navy roll-neck + navy pleated trousers + navy or charcoal coat + brown suede chelseas" },
  { occasion: "Winter, all black", outfit: "Black heavyweight tee + black straight jeans + hip-length black jacket + black chelseas" },
  { occasion: "Office", outfit: "Ivory shirt + charcoal single-pleat trousers, tucked with a black belt + dark-brown derbies + burgundy socks" },
  { occasion: "Weekend", outfit: "Cream heavyweight tee + stone overshirt worn open + dark straight jeans + terrace sneakers + a watch" },
  { occasion: "Weekend, one accent", outfit: "Cream tee + sand chinos + deep-green chore jacket + brown loafers" },
  { occasion: "Summer", outfit: "Ecru linen shirt, sleeves double-rolled + beige pleated linen trousers + clean sneakers + brown belt" },
  { occasion: "Date / smart casual", outfit: "Black shirt, open collar, sleeves rolled + black pleated trousers + black loafers" },
  { occasion: "Evening", outfit: "Charcoal two-piece + a mustard or rust tee underneath (or an ivory shirt) + brown chelseas" },
  { occasion: "Festive", outfit: "Black bandhgala with tonal embroidery + black trousers + black shoes" },
];

export const PAIRINGS: string[] = [
  "Black trousers: ivory, maroon or mustard on top. Beige: brown or white. Grey: white or navy. Navy: cream.",
  "Light denim: grey tee, navy knit, cream shirt, brown leather jacket. Dark denim: ivory shirt, tan jacket, green knit. Black denim: brown shirt, grey layer, black jacket.",
  "Denim on denim: washes two or more steps apart, or exactly the same. One step apart looks like a miss.",
  "Light-light-dark: a light shirt and dark trousers with light shoes, or an all-light outfit with dark shoes.",
  "Socks: crew with sneakers, no-show with loafers, mid-calf with chelseas, over-the-calf with dress shoes.",
];

export type PantKind = { kind: string; role: string; colours: string[] };

/**
 * A pants wardrobe, built from the bottom up, from @maddygstyle's "men's pants" reel (Oct 2026): four kinds of pant and
 * the colours worth owning in each. Paraphrased from the reel's on-screen cards, not a quote.
 */
export const PANT_SOURCE = { handle: "@maddygstyle", url: "https://www.instagram.com/reel/De0FJDoP_BM/" } as const;

export const PANTS: PantKind[] = [
  { kind: "Jeans", role: "The casual base. A medium-dark wash is the one every guy should own: it works casual and dresses up. Straight or relaxed, not skinny.", colours: ["light wash", "cream", "medium wash", "dark wash", "black"] },
  { kind: "Casual chino", role: "Hits the relaxed, casual feeling without looking sloppy. The workhorse for most of your wardrobe.", colours: ["navy", "green", "brown", "black"] },
  { kind: "Pleated trouser", role: "Dress it up for a smart occasion or down a little for a casual one. A single pleat reads sharper than flat-front.", colours: ["cream", "grey", "navy", "brown", "black"] },
  { kind: "Textured / patterned", role: "The more fun pieces that make an outfit: let the pants be the statement and keep the top simple.", colours: ["brown corduroy", "navy pinstripe", "green carpenter", "grey herringbone"] },
];

export type StyleGuide = {
  undertone: Undertone | null;
  palette: (typeof PALETTES)[Undertone];
  tips: Tip[];
  rules: Tip[];
  formulas: typeof FORMULAS;
  pairings: string[];
  pants: PantKind[];
};

export function styleGuide(p: { skinTone: string | null; measurements: Measurements; bodyFrame: BodyFrame }): StyleGuide {
  const undertone = undertoneOf(p.skinTone);
  return { undertone, palette: PALETTES[undertone ?? "neutral"], tips: fitTips(p.measurements ?? {}, p.bodyFrame), rules: RULES, formulas: FORMULAS, pairings: PAIRINGS, pants: PANTS };
}

/**
 * Taste-profile text for the stylist (reads all of it) and Shop (first 400 chars, so colour and fit come first).
 * Shop's ranking treats every word in a sentence with "avoid/never/no" as disliked, so the avoid sentence lists only
 * single, unambiguous words, and preferences are phrased positively ("ivory over stark white").
 */
export function tasteFromGuide(g: StyleGuide): string {
  const pal = g.palette;
  const names = (s: Swatch[]) => s.map((x) => x.name.split(" / ")[0]).join(", ");
  const colour =
    g.undertone === "warm"
      ? `Warm undertone: warm neutrals (${names(pal.neutrals)}) plus at most one accent (${names(pal.accents)}). Prefers ivory or ecru over stark white and warm charcoal over cool grey.`
      : g.undertone === "cool"
        ? `Cool undertone: cool neutrals (${names(pal.neutrals)}) plus at most one accent (${names(pal.accents)}).`
        : `Neutrals (${names(pal.neutrals)}) plus at most one accent (${names(pal.accents)}).`;
  const fit = g.tips
    .map((t) => t.title)
    .filter((t) => !/^Skim|^No skinny/.test(t))
    .join(", ");
  const avoidWords = ["skinny", "oversized", "logos", "loud", "bling", ...(g.undertone === "warm" ? ["neon"] : g.undertone === "cool" ? ["camel", "rust"] : ["neon"])];
  const text = [
    "Holy Drip rules.",
    colour,
    "Two colours per outfit at most. Monochrome head to toe for one long line; heavyweight regular-fit tops that skim; polos, henleys and open collars; vertical stripes only; overshirts worn open; jackets ending at the hip; structured coats.",
    "Straight, relaxed-straight or single-pleat high-rise trousers hemmed to just touch the shoe; tops tucked with a belt or boxy and ending at the waistband.",
    fit ? `Fit focus: ${fit}.` : "",
    "Shoes: terrace sneakers, suede chelseas, loafers, derbies. Minimal, clean lines, subtle detail.",
    `Avoids ${avoidWords.join(", ")}.`,
  ]
    .filter(Boolean)
    .join(" ");
  return text.slice(0, 1200);
}
