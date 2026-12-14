/**
 * Procedural SVG flat-lay garment illustrations for the royalty-free demo wardrobe (SPEC §2, §12).
 * Pure string generation — used by scripts/seed-demo.ts to (re)write public/demo/wardrobe/*.svg.
 */

export type Shape =
  | "tshirt" | "shirt" | "polo" | "sweater" | "hoodie" | "kurta" | "sherwani" | "nehru" | "bandhgala" | "blazer"
  | "trousers" | "jeans" | "shorts" | "churidar" | "joggers" | "saree" | "lehenga" | "dupatta" | "anarkali" | "dress"
  | "sneakers" | "loafers" | "juttis" | "mojaris" | "boots" | "watch" | "belt" | "tote" | "sunglasses" | "jhumkas" | "potli"
  | "coat" | "parka" | "puffer" | "rainshell" | "jacket" | "cardigan" | "turtleneck" | "skirt"
  | "winterboots" | "beanie" | "scarf" | "gloves" | "backpack";

export type Motif = "stripe" | "check" | "dots" | "paisley" | "floral" | "chikankari" | "block" | "denim" | "knit" | "cable" | "rib" | null;

export type ArtSpec = { shape: Shape; main: string; second?: string; accent?: string; motif?: Motif };

function mix(hex: string, target: string, t: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const a = p(hex), b = p(target);
  return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, "0")).join("");
}
const darker = (h: string, t = 0.35) => mix(h, "#000000", t);
const lighter = (h: string, t = 0.35) => mix(h, "#ffffff", t);

type Pal = { main: string; second: string; accent: string; dark: string; light: string };
type Kit = {
  c: Pal;
  /** Main fabric surface with pattern + shading. */
  body: (d: string) => string;
  fill: (d: string, color: string, opacity?: number) => string;
  line: (d: string, color?: string, width?: number, dash?: string) => string;
  dot: (x: number, y: number, r: number, color: string) => string;
};

function motifPattern(m: Motif, c: Pal): string {
  const wrap = (w: number, h: number, inner: string, rotate = 0) =>
    `<pattern id="m" width="${w}" height="${h}" patternUnits="userSpaceOnUse"${rotate ? ` patternTransform="rotate(${rotate})"` : ""}><rect width="${w}" height="${h}" fill="${c.main}"/>${inner}</pattern>`;
  switch (m) {
    case "stripe":
      return wrap(18, 18, `<rect x="0" width="5" height="18" fill="${c.second}" opacity=".85"/>`);
    case "check":
      return wrap(28, 28, `<rect width="12" height="28" fill="${c.second}" opacity=".45"/><rect width="28" height="12" fill="${c.second}" opacity=".45"/><rect x="18" width="2" height="28" fill="${c.accent}" opacity=".6"/>`);
    case "dots":
      return wrap(22, 22, `<circle cx="6" cy="6" r="2.4" fill="${c.second}"/><circle cx="17" cy="17" r="2.4" fill="${c.second}"/>`);
    case "paisley":
      return wrap(46, 46, `<path d="M14 30c-8-2-9-14 0-16 7-1 10 7 6 12-3 4-1 8 4 9-4 2-8-1-10-5z" fill="${c.second}" opacity=".8"/><path d="M38 12c-5-1-6-9 0-10 4 0 6 4 4 8-2 2 0 5 2 5-2 1-5 0-6-3z" fill="${c.accent}" opacity=".75"/><circle cx="36" cy="36" r="2" fill="${c.second}"/>`, 12);
    case "floral": {
      const flower = (x: number, y: number, col: string) =>
        [0, 72, 144, 216, 288].map((a) => `<ellipse cx="${x}" cy="${y - 4}" rx="2.6" ry="4.5" fill="${col}" transform="rotate(${a} ${x} ${y})"/>`).join("") +
        `<circle cx="${x}" cy="${y}" r="2" fill="${c.accent}"/>`;
      return wrap(40, 40, flower(10, 10, c.second) + flower(30, 30, c.second));
    }
    case "chikankari": {
      const sprig = (x: number, y: number) =>
        `<g fill="none" stroke="${c.second}" stroke-width="1.1" opacity=".9"><circle cx="${x}" cy="${y}" r="3"/><path d="M${x} ${y + 3}v7M${x - 4} ${y + 7}q4-2 4 1M${x + 4} ${y + 7}q-4-2-4 1"/></g>`;
      return wrap(34, 34, sprig(9, 6) + sprig(26, 22));
    }
    case "block":
      return wrap(30, 30, `<path d="M15 5l5 10-5 10-5-10z" fill="${c.second}" opacity=".85"/><circle cx="0" cy="0" r="3" fill="${c.accent}"/><circle cx="30" cy="30" r="3" fill="${c.accent}"/><circle cx="30" cy="0" r="3" fill="${c.accent}"/><circle cx="0" cy="30" r="3" fill="${c.accent}"/>`);
    case "denim":
      return wrap(6, 6, `<path d="M0 6L6 0" stroke="${lighter(c.main, 0.18)}" stroke-width="1.2" opacity=".7"/>`, 0);
    case "knit":
      return wrap(12, 10, `<path d="M0 0l6 6 6-6M0 5l6 6 6-6" fill="none" stroke="${darker(c.main, 0.15)}" stroke-width="1.2" opacity=".6"/>`);
    case "cable":
      return wrap(24, 28, `<path d="M6 0q8 7 0 14t0 14M18 0q-8 7 0 14t0 14" fill="none" stroke="${darker(c.main, 0.16)}" stroke-width="2.2" opacity=".75"/><path d="M12 0v28" stroke="${lighter(c.main, 0.2)}" stroke-width="1" opacity=".6"/>`);
    case "rib":
      return wrap(8, 8, `<path d="M2 0v8" stroke="${darker(c.main, 0.14)}" stroke-width="1.6" opacity=".7"/>`);
    default:
      return "";
  }
}

/* ---------- silhouettes (viewBox 0 0 400 480) ---------- */

const S: Record<Shape, (k: Kit) => string> = {
  tshirt: (k) => {
    const d = "M140 70l30-12q30 22 60 0l30 12 70 40-25 50-33-15v255q-72 12-144 0V145l-33 15-25-50z";
    return k.body(d) + k.line("M170 58q30 34 60 0", k.c.dark, 3) + k.line("M95 160l33-15M305 160l-33-15", k.c.dark, 1.5, "4 4");
  },
  polo: (k) => {
    const d = "M140 70l30-12q30 18 60 0l30 12 70 40-25 50-33-15v255q-72 12-144 0V145l-33 15-25-50z";
    return k.body(d) + k.fill("M170 58l30 22-20 16-16-28zM230 58l-30 22 20 16 16-28z", k.c.light) + k.line("M200 80v60", k.c.dark, 2) + k.dot(200, 100, 3.5, k.c.light) + k.dot(200, 124, 3.5, k.c.light);
  },
  sweater: (k) => {
    const d = "M150 70l28-10q22 16 44 0l28 10 50 28q20 110 30 240l-34 6q-12-120-24-190v248q-72 12-144 0V164q-12 70-24 190l-34-6q10-130 30-240z";
    return k.body(d) + k.fill("M126 396q74 14 148 0v18q-74 12-148 0z", k.c.dark, 0.35) + k.fill("M80 346l34-6 2 18-34 6zM320 346l-34-6-2 18 34 6z", k.c.dark, 0.35) + k.line("M178 60q22 26 44 0", k.c.dark, 4);
  },
  hoodie: (k) => {
    const d = "M150 78l20-8q-10-40 30-48 40 8 30 48l20 8 50 28q20 110 30 240l-34 6q-12-120-24-190v248q-72 12-144 0V172q-12 70-24 190l-34-6q10-130 30-240z";
    return k.body(d) + k.fill("M170 70q30 40 60 0q-6 30-30 34-24-4-30-34z", k.c.dark, 0.4) + k.fill("M150 300h100l12 60H138z", k.c.dark, 0.18) + k.line("M190 100l-4 70M210 100l4 70", k.c.light, 2);
  },
  shirt: (k) => {
    const d = "M150 70l28-14 22 16 22-16 28 14 50 25q18 85 30 235l-30 6q-10-96-25-171v245q-75 8-150 0V165q-15 75-25 171l-30-6q12-150 30-235z";
    const buttons = [110, 150, 190, 230, 270, 310, 350].map((y) => k.dot(204, y, 3, k.c.light)).join("");
    return k.body(d) + k.fill("M178 56l22 16-14 24-18-26zM222 56l-22 16 14 24 18-26z", k.c.light, 0.9) + k.line("M200 72v338", k.c.dark, 1.5) + buttons + k.line("M74 318l28 4M326 318l-28 4", k.c.dark, 1.5);
  },
  kurta: (k) => {
    const d = "M155 62l30-10h30l30 10 50 26q23 102 31 232l-28 6q-10-96-26-176l10 305q-82 10-164 0l10-305q-16 80-26 176l-28-6q8-130 31-232z";
    return (
      k.body(d) +
      k.fill("M182 52q18-6 36 0v9q-18-6-36 0z", k.c.accent) +
      k.line("M200 60v110", k.c.dark, 1.5) +
      [84, 108, 132, 156].map((y) => k.dot(204, y, 2.6, k.c.accent)).join("") +
      k.line("M128 390l-4 65M272 390l4 65", k.c.dark, 1.5) +
      k.fill("M118 448q82 10 164 0l2 8q-84 10-168 0z", k.c.accent, 0.9)
    );
  },
  sherwani: (k) => {
    const d = "M152 60l32-10h32l32 10 52 26q22 110 30 240l-30 6q-10-100-26-180l8 312q-84 10-168 0l8-312q-16 80-26 180l-30-6q8-130 30-240z";
    const buttons = [80, 112, 144, 176, 208, 240, 272].map((y) => k.dot(200, y, 4, k.c.accent)).join("");
    return (
      k.body(d) +
      k.fill("M180 50q20-7 40 0v12q-20-7-40 0z", k.c.accent) +
      k.fill("M196 62h8v400h-8z", k.c.accent, 0.55) +
      buttons +
      k.fill("M118 440q82 12 164 0l2 18q-84 12-168 0z", k.c.accent, 0.95) +
      k.line("M118 432q82 12 164 0", k.c.accent, 1.5, "2 4") +
      k.fill("M70 320l30-6 2 14-30 6zM330 320l-30-6-2 14 30 6z", k.c.accent)
    );
  },
  nehru: (k) => {
    const d = "M148 70l36-12q16 12 32 0l36 12 12 50q-14 22-10 52l10 214q-64 12-128 0l10-214q4-30-10-52z";
    return (
      k.body(d) +
      k.fill("M184 58q16 8 32 0v10q-16 8-32 0z", k.c.dark, 0.5) +
      k.line("M200 68v318", k.c.dark, 1.5) +
      [110, 150, 190, 230, 270, 310].map((y) => k.dot(206, y, 3.4, k.c.accent)).join("") +
      k.line("M150 290h34M222 200h28", k.c.dark, 2)
    );
  },
  bandhgala: (k) => {
    const d = "M150 66l34-12q16 10 32 0l34 12 50 26q20 100 30 240l-30 6q-10-100-24-170l4 250q-76 12-152 0l4-250q-14 70-24 170l-30-6q10-140 30-240z";
    return (
      k.body(d) +
      k.fill("M184 54q16 8 32 0v12q-16 8-32 0z", k.c.dark, 0.45) +
      k.line("M200 66v346", k.c.dark, 1.6) +
      [100, 140, 180, 220, 260, 300].map((y) => k.dot(207, y, 3.6, k.c.accent)).join("") +
      k.line("M140 300h40M222 300h40M222 160h30", k.c.dark, 2)
    );
  },
  blazer: (k) => {
    const d = "M148 66l34-12 18 14 18-14 34 12 50 26q20 100 30 240l-30 6q-10-100-24-170l4 252q-78 12-156 0l4-252q-14 70-24 170l-30-6q10-140 30-240z";
    return (
      k.body(d) +
      k.fill("M182 54l18 14v40l-10 136-32-150 6-32zM218 54l-18 14v40l10 136 32-150-6-32z", k.c.dark, 0.28) +
      k.line("M182 54l-6 32 32 150M218 54l6 32-32 150", k.c.dark, 1.6) +
      k.dot(200, 270, 4, k.c.dark) + k.dot(200, 310, 4, k.c.dark) +
      k.line("M140 320h40M220 320h40M224 160h30", k.c.dark, 2)
    );
  },
  trousers: (k) => {
    const d = "M130 50h140l12 390h-64l-18-288-18 288h-64z";
    return k.body(d) + k.line("M130 74h140", k.c.dark, 2) + k.line("M200 74v76", k.c.dark, 1.5) + k.line("M166 90l-6 340M234 90l6 340", k.c.dark, 1, "6 6") + k.line("M140 74q20 30 40 20M260 74q-20 30-40 20", k.c.dark, 1.5);
  },
  jeans: (k) => {
    const d = "M130 50h140l12 390h-64l-18-288-18 288h-64z";
    const st = darker(k.c.accent, 0);
    return k.body(d) + k.line("M130 74h140", st, 1.6, "4 3") + k.line("M140 74q20 36 46 22M260 74q-20 36-46 22", st, 1.6, "4 3") + k.line("M200 74v80", st, 1.6, "4 3") + k.line("M132 120l-8 318M268 120l8 318", st, 1.2, "4 3") + k.dot(200, 64, 4, k.c.accent);
  },
  shorts: (k) => {
    const d = "M130 70h140l16 190-76 12-10-120-10 120-76-12z";
    return k.body(d) + k.line("M130 94h140", k.c.dark, 2) + k.line("M200 94v60", k.c.dark, 1.5) + k.line("M126 244l70 10M274 244l-70 10", k.c.dark, 1.2, "4 4");
  },
  churidar: (k) => {
    const d = "M148 50h104l-10 250-8 150h-28l-6-300-6 300h-28l-8-150z";
    const gathers = [372, 384, 396, 408, 420, 432].map((y) => `M168 ${y}q8 4 18 0M214 ${y}q8 4 18 0`).join("");
    return k.body(d) + k.line("M148 66h104", k.c.dark, 2) + k.line(gathers, k.c.dark, 1.4) + k.line("M200 52l-8 30", k.c.accent, 2);
  },
  joggers: (k) => {
    const d = "M134 52h132l8 370h-56l-18-270-18 270h-56z";
    return k.body(d) + k.fill("M134 52h132v24H134z", k.c.dark, 0.3) + k.fill("M144 410h56v22h-56zM200 410h56v22h-56z", k.c.dark, 0.3) + k.line("M190 76l-6 30M210 76l6 30", k.c.light, 2);
  },
  saree: (k) => {
    const back = "M86 120h228v280H86z";
    const front = "M106 90h208v290H106z";
    return (
      k.fill(back, k.c.dark, 0.9) +
      k.body(front) +
      k.fill("M106 90h208v26H106zM106 354h208v26H106z", k.c.accent) +
      k.line("M106 122h208M106 348h208", k.c.accent, 2, "3 4") +
      k.fill("M214 116l100 0 0 160z", k.c.second, 0.9) +
      [0, 1, 2, 3, 4].map((i) => k.dot(250 + i * 14, 132 + i * 24, 4, k.c.accent)).join("") +
      k.fill("M86 400h228v14H86z", k.c.accent, 0.8)
    );
  },
  lehenga: (k) => {
    const d = "M160 60h80l10 30q80 210 110 350-160 34-320 0 30-140 110-350z";
    const kali = [90, 130, 170, 230, 270, 310].map((x) => `M${200 + (x - 200) * 0.25} 92L${x} 446`).join("");
    return (
      k.body(d) +
      k.fill("M160 60h80l4 18h-88z", k.c.accent) +
      k.line(kali, k.c.dark, 1, "2 5") +
      k.fill("M48 410q152 30 304 0l8 30q-160 34-320 0z", k.c.accent) +
      k.line("M56 400q144 28 288 0", k.c.accent, 2, "3 4") +
      k.line("M200 78v18", k.c.accent, 3)
    );
  },
  dupatta: (k) => {
    const d = "M120 40h70l90 380h-70z";
    const tassels = [214, 228, 242, 256, 270].map((x) => `M${x} 420v22`).join("");
    return k.body(d) + k.fill("M120 40h14l90 380h-14zM176 40h14l90 380h-14z", k.c.accent) + k.line(tassels, k.c.accent, 2.4) + [0, 1, 2, 3, 4, 5].map((i) => k.dot(170 + i * 16, 110 + i * 56, 3, k.c.accent)).join("");
  },
  anarkali: (k) => {
    const d = "M166 60l20-8h28l20 8 46 26q16 70 24 170l-26 4q-8-60-18-110l-6 30q90 170 110 280-170 30-340 0 20-110 110-280l-6-30q-10 50-18 110l-26-4q8-100 24-170z";
    return k.body(d) + k.fill("M150 170h100l4 14H146z", k.c.accent) + k.fill("M32 432q168 28 336 0l4 20q-170 30-344 0z", k.c.accent) + k.line("M200 184l-60 250M200 184l60 250M200 184v256", k.c.dark, 1, "2 6") + k.fill("M186 52q14 20 28 0z", k.c.dark, 0.4);
  },
  dress: (k) => {
    const d = "M160 50l18 4q22 26 44 0l18-4 20 70-14 70q70 120 84 250-130 22-260 0 14-130 84-250l-14-70z";
    return k.body(d) + k.line("M150 190h100", k.c.dark, 2) + k.line("M178 54q22 36 44 0", k.c.dark, 2.5);
  },
  sneakers: (k) => {
    const one = (dx: number, dy: number, op = 1) =>
      `<g transform="translate(${dx} ${dy})" opacity="${op}">` +
      k.body("M60 300q0-60 50-70l60-15q30-25 60-15l70 40q50 10 50 50v15H60z") +
      k.fill("M55 300h300q3 25-15 30H70q-18-2-15-30z", k.c.second) +
      k.line("M178 222l14 20M194 214l14 22M210 210l14 22M226 208l14 22", k.c.light, 3) +
      k.fill("M250 240q40 4 60 30l-80-6z", k.c.accent, 0.9) +
      `</g>`;
    return one(20, -70, 0.92) + one(-10, 40);
  },
  loafers: (k) => {
    const one = (dx: number, dy: number) =>
      `<g transform="translate(${dx} ${dy})">` +
      k.body("M60 300q0-40 40-50l90-14q60-4 110 18 50 14 50 46H60z") +
      k.fill("M56 300h304v12q-4 10-14 10H70q-14 0-14-12z", k.c.dark, 0.85) +
      k.fill("M170 250h70l6 14h-82z", k.c.dark, 0.55) +
      k.line("M100 262q100-24 200 2", k.c.dark, 1.2, "3 3") +
      `</g>`;
    return one(10, -70) + one(-10, 40);
  },
  juttis: (k) => {
    const one = (dx: number, dy: number) =>
      `<g transform="translate(${dx} ${dy})">` +
      k.body("M50 300q20-50 80-56l100-6q70 0 120 40l6 22H50z") +
      k.fill("M50 300h306v10H54z", k.c.dark, 0.7) +
      k.fill("M200 244q60-2 110 30l-20 6q-40-26-90-24z", k.c.accent) +
      [0, 1, 2, 3, 4].map((i) => k.dot(220 + i * 18, 256 + i * 5, 3, k.c.accent)).join("") +
      `</g>`;
    return one(10, -70) + one(-10, 40);
  },
  mojaris: (k) => {
    const one = (dx: number, dy: number) =>
      `<g transform="translate(${dx} ${dy})">` +
      k.body("M50 300q20-50 80-56l100-6q60 0 110 30 30-10 30-40 14 30-10 60l-4 12H50z") +
      k.fill("M50 300h300v10H54z", k.c.dark, 0.7) +
      k.fill("M190 246q50-6 100 20l-12 8q-40-20-88-18z", k.c.accent) +
      [0, 1, 2, 3].map((i) => k.dot(214 + i * 20, 258 + i * 5, 3.2, k.c.second)).join("") +
      `</g>`;
    return one(10, -70) + one(-10, 40);
  },
  boots: (k) => {
    const one = (dx: number, dy: number) =>
      `<g transform="translate(${dx} ${dy})">` +
      k.body("M120 120h90v130q70 6 120 30 30 14 30 40v10H110l10-60z") +
      k.fill("M106 320h254v16H110z", k.c.dark, 0.85) +
      k.fill("M200 140h12v96h-12z", k.c.dark, 0.4) +
      k.fill("M118 112h96v10h-96z", k.c.dark, 0.5) +
      `</g>`;
    return one(-60, -40) + one(-10, 30);
  },
  watch: (k) => {
    const ticks = Array.from({ length: 12 }, (_, i) => {
      const a = (i * Math.PI) / 6, r1 = 52, r2 = 60;
      return `M${200 + r1 * Math.sin(a)} ${240 - r1 * Math.cos(a)}L${200 + r2 * Math.sin(a)} ${240 - r2 * Math.cos(a)}`;
    }).join("");
    return (
      k.body("M170 40h60l6 130h-72zM164 310h72l-6 130h-60z") +
      k.line("M172 80h56M172 120h56M172 360h56M172 400h56", k.c.dark, 1.2) +
      `<circle cx="200" cy="240" r="84" fill="${k.c.accent}"/><circle cx="200" cy="240" r="72" fill="${k.c.second}"/>` +
      k.line(ticks, k.c.accent, 3) +
      k.line("M200 240l0-44M200 240l30 16", k.c.dark, 4) +
      `<rect x="282" y="232" width="14" height="16" rx="3" fill="${k.c.accent}"/>`
    );
  },
  belt: (k) =>
    k.body("M40 210h300q20 0 20 20v20q0 20-20 20H40z") +
    `<rect x="70" y="196" width="60" height="88" rx="8" fill="none" stroke="${k.c.accent}" stroke-width="10"/>` +
    k.line("M100 240h40", k.c.accent, 6) +
    [200, 230, 260, 290].map((x) => k.dot(x, 240, 4, k.c.dark)).join("") +
    k.line("M44 218h300M44 262h300", k.c.light, 1, "3 3"),
  tote: (k) =>
    k.line("M150 170q0-90 50-90t50 90", k.c.dark, 10) +
    k.body("M100 170h200l24 250H76z") +
    k.fill("M100 170h200v24H100z", k.c.dark, 0.25) +
    k.line("M120 200v200M280 200v200", k.c.dark, 1, "4 4"),
  sunglasses: (k) =>
    `<path d="M70 210q0-20 20-20h80q20 0 20 20v20q-4 50-60 50-60 0-60-50zM210 210q0-20 20-20h80q20 0 20 20v20q0 50-60 50-56 0-60-50z" fill="${k.c.main}" opacity=".9"/>` +
    k.line("M70 210q0-20 20-20h80q20 0 20 20v20q-4 50-60 50-60 0-60-50zM210 210q0-20 20-20h80q20 0 20 20v20q0 50-60 50-56 0-60-50z", k.c.accent, 5) +
    k.line("M190 206q10-10 20 0M70 204l-30-10M330 204l30-10", k.c.accent, 5) +
    k.fill("M90 204q20-8 40 0l-30 40z", "#ffffff", 0.25),
  jhumkas: (k) => {
    const one = (x: number) =>
      k.dot(x, 120, 10, k.c.main) +
      k.line(`M${x} 130v24`, k.c.main, 3) +
      k.fill(`M${x - 46} 250q0-90 46-96 46 6 46 96z`, k.c.main) +
      k.line(`M${x - 40} 230q40-20 80 0`, k.c.dark, 2, "2 4") +
      Array.from({ length: 9 }, (_, i) => k.dot(x - 40 + i * 10, 262 + (i % 2) * 6, 5, i % 2 ? k.c.second : k.c.accent)).join("");
    return one(130) + one(270);
  },
  potli: (k) =>
    k.line("M170 120q30-70 60 0", k.c.accent, 4) +
    k.body("M160 140q40 20 80 0l10 20q70 60 60 170-6 70-110 80-104-10-110-80-10-110 60-170z") +
    k.fill("M150 160q50 22 100 0v14q-50 22-100 0z", k.c.accent) +
    [0, 1, 2, 3, 4, 5].map((i) => k.dot(150 + i * 20, 300 + (i % 2) * 10, 5, k.c.accent)).join("") +
    k.dot(170, 180, 4, k.c.second) + k.dot(230, 180, 4, k.c.second),
  coat: (k) => {
    const d = "M148 62l34-12 18 14 18-14 34 12 50 26q20 110 30 252l-30 6q-10-100-24-182l8 302q-84 12-168 0l8-302q-14 82-24 182l-30-6q10-142 30-252z";
    return (
      k.body(d) +
      k.fill("M182 50l18 14v34l-12 120-34-140 8-28zM218 50l-18 14v34l12 120 34-140-8-28z", k.c.dark, 0.28) +
      k.line("M182 50l-8 28 34 140M218 50l8 28-34 140", k.c.dark, 1.6) +
      [250, 300, 350].map((y) => k.dot(182, y, 4.5, k.c.dark) + k.dot(218, y, 4.5, k.c.dark)).join("") +
      k.line("M136 330h40M224 330h40", k.c.dark, 2) +
      k.line("M200 218v240", k.c.dark, 1.2)
    );
  },
  parka: (k) => {
    const d = "M146 94l26-8q-16-46 28-58 44 12 28 58l26 8 52 28q20 110 30 250l-32 6q-10-100-24-172l6 272q-80 12-160 0l6-272q-14 72-24 172l-32-6q10-140 30-250z";
    return (
      k.body(d) +
      k.fill("M172 86q28 40 56 0q-4 24-28 30-24-6-28-30z", k.c.dark, 0.45) +
      k.line("M168 90q-6-50 32-56 38 6 32 56", k.c.light, 9, "3 3") +
      k.line("M200 112v344", k.c.dark, 2) +
      k.line("M200 112v344", k.c.light, 1, "2 3") +
      k.fill("M138 300h46v52h-46zM216 300h46v52h-46z", k.c.dark, 0.25) +
      k.line("M138 300h46M216 300h46", k.c.dark, 2) +
      k.line("M128 240q72 10 144 0", k.c.dark, 1.4, "4 4") +
      k.fill("M74 368l32-6 2 14-32 6zM326 368l-32-6-2 14 32 6z", k.c.dark, 0.4)
    );
  },
  puffer: (k) => {
    const d = "M150 70l28-10q22 14 44 0l28 10 54 30q20 110 28 230l-36 8q-10-100-22-170v232q-74 14-148 0V168q-12 70-22 170l-36-8q8-120 28-230z";
    const baffles = [118, 156, 194, 232, 270, 308, 346].map((y) => `M128 ${y}q72 10 144 0`).join("");
    const sleeves = [150, 200, 250, 300].map((y) => `M${86 - (y - 150) * 0.06} ${y}l34 -4M${314 + (y - 150) * 0.06} ${y}l-34 -4`).join("");
    return (
      k.body(d) +
      k.line(baffles, k.c.dark, 1.6) +
      k.line(sleeves, k.c.dark, 1.4) +
      k.fill("M176 52h48v22q-24 8-48 0z", k.c.dark, 0.35) +
      k.line("M200 60v342", k.c.dark, 2)
    );
  },
  rainshell: (k) => {
    const d = "M150 82l20-8q-10-44 30-52 40 8 30 52l20 8 50 28q20 110 30 246l-34 6q-12-120-24-192v262q-72 12-144 0V178q-12 72-24 192l-34-6q10-136 30-246z";
    return (
      k.body(d) +
      k.fill("M170 74q30 40 60 0q-6 30-30 34-24-4-30-34z", k.c.dark, 0.4) +
      k.fill("M194 100h12v346h-12z", k.c.dark, 0.25) +
      k.line("M200 100v346", k.c.dark, 1.5) +
      k.fill("M140 280h44v10h-44zM216 280h44v10h-44z", k.c.dark, 0.45) +
      k.line("M162 290v40M238 290v40", k.c.dark, 1.2, "3 3") +
      k.dot(186, 118, 3, k.c.light) + k.dot(214, 118, 3, k.c.light)
    );
  },
  jacket: (k) => {
    const d = "M150 66l30-12 20 12 20-12 30 12 50 26q20 100 30 230l-30 6q-10-96-24-166v226q-76 10-152 0V162q-14 70-24 166l-30-6q10-130 30-230z";
    return (
      k.body(d) +
      k.fill("M180 54l20 12-12 34-26-30zM220 54l-20 12 12 34 26-30z", k.c.dark, 0.3) +
      k.line("M200 66v334", k.c.dark, 1.6) +
      [120, 170, 220, 270, 320, 370].map((y) => k.dot(208, y, 3.2, k.c.dark)).join("") +
      k.line("M140 190h44v44h-44zM216 190h44v44h-44zM140 290h44v48h-44zM216 290h44v48h-44z", k.c.dark, 1.4, "4 3")
    );
  },
  cardigan: (k) => {
    const d = "M150 70l28-10q22 0 22 40 0-40 22-40l28 10 50 28q20 110 30 240l-34 6q-12-120-24-190v248q-72 12-144 0V164q-12 70-24 190l-34-6q10-130 30-240z";
    return (
      k.body(d) +
      k.line("M178 60l22 130 22-130", k.c.dark, 2.5) +
      k.line("M200 190v222", k.c.dark, 1.6) +
      [220, 260, 300, 340, 380].map((y) => k.dot(207, y, 3.4, k.c.light)).join("") +
      k.fill("M126 396q74 14 148 0v18q-74 12-148 0z", k.c.dark, 0.3) +
      k.fill("M80 346l34-6 2 18-34 6zM320 346l-34-6-2 18 34 6z", k.c.dark, 0.3)
    );
  },
  turtleneck: (k) => {
    const d = "M150 74l26-8q24 8 48 0l26 8 50 28q20 110 30 240l-34 6q-12-120-24-190v248q-72 12-144 0V168q-12 70-24 190l-34-6q10-130 30-240z";
    return (
      k.body(d) +
      k.body("M174 30h52v40q-26 8-52 0z") +
      k.line("M182 34v34M192 34v36M202 34v36M212 34v36M220 34v34", k.c.dark, 1.2) +
      k.fill("M126 400q74 14 148 0v18q-74 12-148 0z", k.c.dark, 0.3) +
      k.fill("M80 350l34-6 2 18-34 6zM320 350l-34-6-2 18 34 6z", k.c.dark, 0.3)
    );
  },
  skirt: (k) => {
    const d = "M150 70h100l6 20q50 160 64 330-120 20-240 0 14-170 64-330z";
    return k.body(d) + k.fill("M150 70h100v22H150z", k.c.dark, 0.3) + k.line("M180 92l-30 330M220 92l30 330M200 92v334", k.c.dark, 1, "3 6");
  },
  winterboots: (k) => {
    const one = (dx: number, dy: number) =>
      `<g transform="translate(${dx} ${dy})">` +
      k.body("M118 108h100v150q66 10 112 32 30 14 30 40v8H108l10-60z") +
      k.fill("M104 330h258v26q-6 8-16 8H112q-10 0-8-12z", k.c.dark, 0.9) +
      k.line("M118 352h240", k.c.light, 2, "6 8") +
      k.fill("M112 96h112v26H112z", k.c.light, 0.95) +
      k.line("M146 140l40 14M146 168l40 14M146 196l40 14M146 224l40 14M186 140l-40 14M186 168l-40 14M186 196l-40 14M186 224l-40 14", k.c.accent, 2) +
      `</g>`;
    return one(-60, -40) + one(-10, 30);
  },
  beanie: (k) =>
    k.body("M110 290q0-170 90-170t90 170z") +
    k.body("M98 280h204v70q-102 14-204 0z") +
    k.line("M114 290v54M134 290v56M154 290v57M174 290v58M194 290v58M214 290v58M234 290v57M254 290v56M274 290v55M290 290v52", k.c.dark, 1.4) +
    k.line("M150 260q0-90 50-120M250 260q0-90-50-120M200 140v130", k.c.dark, 1, "3 4"),
  scarf: (k) =>
    k.body("M140 40h80v300h-80z") +
    k.body("M190 180h80l24 230h-80z") +
    k.fill("M140 40h80v300h-80z", k.c.dark, 0.08) +
    k.line("M220 410v26M232 410v26M244 410v26M256 410v26M268 410v26M280 410v26M292 410v26", k.c.dark, 2.4) +
    k.line("M140 340v24M152 340v24M164 340v24M176 340v24M188 340v24M200 340v24M212 340v24", k.c.dark, 2.4),
  gloves: (k) => {
    const one = (dx: number, dy: number, flip: boolean) =>
      `<g transform="translate(${dx} ${dy})${flip ? " scale(-1 1) translate(-400 0)" : ""}">` +
      k.body("M150 360v-110q-30-30-44-70-6-18 8-22 14-2 22 14l22 40v-112q0-16 13-16t13 16v-10q0-16 13-16t13 16v12q0-16 13-16t13 16v12q0-14 12-14t12 14v150q0 30-20 50v56z") +
      k.fill("M146 360h104v60H146z", k.c.dark, 0.6) +
      k.line("M158 364v52M172 364v52M186 364v52M200 364v52M214 364v52M228 364v52M240 364v52", k.c.light, 1.2) +
      k.line("M174 150v100M200 140v110M226 150v100", k.c.dark, 1, "3 4") +
      `</g>`;
    return one(-70, 0, false) + one(70, 20, true);
  },
  backpack: (k) =>
    k.line("M170 80q0-40 30-40t30 40", k.c.dark, 8) +
    k.body("M118 110q0-40 40-40h84q40 0 40 40v300q0 20-20 20H138q-20 0-20-20z") +
    k.fill("M118 150q82-30 164 0v14q-82-30-164 0z", k.c.dark, 0.3) +
    k.body("M142 270h116v120q0 12-12 12H154q-12 0-12-12z") +
    k.line("M142 290h116", k.c.dark, 2) +
    k.line("M150 132q50-20 100 0", k.c.dark, 1.5, "4 3") +
    k.fill("M190 296h20v10h-20z", k.c.light),
};

export function garmentSvg(spec: ArtSpec): string {
  const c: Pal = {
    main: spec.main,
    second: spec.second ?? lighter(spec.main, 0.5),
    accent: spec.accent ?? darker(spec.main, 0.45),
    dark: darker(spec.main, 0.45),
    light: lighter(spec.main, 0.55),
  };
  const pattern = motifPattern(spec.motif ?? null, c);
  const mainFill = pattern ? "url(#m)" : c.main;
  const k: Kit = {
    c,
    body: (d) => `<path d="${d}" fill="${mainFill}"/><path d="${d}" fill="url(#shade)"/><path d="${d}" fill="none" stroke="${c.dark}" stroke-opacity=".35" stroke-width="1.5" stroke-linejoin="round"/>`,
    fill: (d, color, opacity = 1) => `<path d="${d}" fill="${color}"${opacity < 1 ? ` opacity="${opacity}"` : ""}/>`,
    line: (d, color = c.dark, width = 2, dash) =>
      `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`,
    dot: (x, y, r, color) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>`,
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 480" width="400" height="480">
<defs>
<linearGradient id="shade" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".18"/></linearGradient>
<radialGradient id="floor" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#000" stop-opacity=".16"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
${pattern}
</defs>
<ellipse cx="200" cy="462" rx="150" ry="12" fill="url(#floor)"/>
${S[spec.shape](k)}
</svg>
`;
}
