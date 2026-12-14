/**
 * Cold-start style quiz: sample looks + deterministic taste-profile seed (no AI call).
 * Pure module, shared by the onboarding UI, the profile API and tests.
 *
 * The default 16 looks are Western-led (workwear, smart casual, street, Toronto winter, evening, minimal, colour).
 * Indian and fusion looks are swapped in only when "Include Indian wear" is on (see `quizLooksFor`).
 */
export type QuizTradition = "western" | "indian" | "fusion";
export type QuizFormality = "casual" | "smart" | "formal" | "occasion";
export type QuizPalette = "neutral" | "earthy" | "jewel" | "pastel" | "monochrome";

export type QuizLook = {
  id: string;
  title: string;
  caption: string;
  tradition: QuizTradition;
  bold: boolean;
  formality: QuizFormality;
  palette: QuizPalette;
  image: string;
};

const L = (
  id: string,
  title: string,
  caption: string,
  tradition: QuizTradition,
  bold: boolean,
  formality: QuizFormality,
  palette: QuizPalette,
): QuizLook => ({ id, title, caption, tradition, bold, formality, palette, image: `/demo/quiz/${id}.svg` });

/** Default quiz: 16 Western-led looks. */
export const QUIZ_LOOKS: QuizLook[] = [
  L("q01", "Linen & chinos", "Open-collar linen shirt, stone chinos, loafers", "western", false, "casual", "neutral"),
  L("q02", "Charcoal two-piece", "Sharp single-breasted suit, white shirt, oxfords", "western", false, "formal", "monochrome"),
  L("q03", "Street graphic", "Oversized graphic tee, cargo trousers, chunky sneakers", "western", true, "casual", "monochrome"),
  L("q04", "Camel overcoat", "Camel coat over a rollneck, tailored trousers", "western", false, "smart", "earthy"),
  L("q05", "Winter parka", "Hooded olive parka, dark denim, lace-up winter boots, a wool beanie", "western", false, "casual", "earthy"),
  L("q06", "Layered knits", "Cream cable knit over an oxford collar, grey wool trousers, chelsea boots", "western", false, "smart", "neutral"),
  L("q07", "Office separates", "Blue oxford shirt, navy tailored trousers, brown derbies", "western", false, "smart", "neutral"),
  L("q08", "Evening slip dress", "Emerald satin slip dress, cropped black jacket, heeled boots", "western", true, "occasion", "jewel"),
  L("q09", "Trench & denim", "Stone trench coat, striped tee, straight jeans, white sneakers", "western", false, "casual", "neutral"),
  L("q10", "Blazer & dark denim", "Navy blazer, white tee, dark denim, loafers", "western", false, "smart", "monochrome"),
  L("q11", "All black", "Black knit, black trousers, black boots, nothing else", "western", false, "smart", "monochrome"),
  L("q12", "Colour block", "Saturated colour-block knit with wide-leg trousers", "western", true, "casual", "jewel"),
  L("q13", "Easy athleisure", "Zip track jacket, joggers, clean white trainers", "western", false, "casual", "monochrome"),
  L("q14", "Resort florals", "Printed camp-collar shirt, pleated shorts, sandals", "western", true, "casual", "pastel"),
  L("q15", "Black tie", "Midnight tuxedo, satin lapels, patent shoes", "western", false, "formal", "monochrome"),
  L("q16", "Party sequins", "Silver sequin top, wide black trousers, block heels", "western", true, "occasion", "monochrome"),
];

/** Indian and fusion looks, swapped in when Indian wear is on. */
export const QUIZ_LOOKS_INDIAN: QuizLook[] = [
  L("q17", "Ivory chikankari", "Hand-embroidered ivory kurta, churidar, kolhapuris", "indian", false, "casual", "neutral"),
  L("q18", "Emerald sherwani", "Silk sherwani with zardozi, ivory churidar, mojaris", "indian", true, "occasion", "jewel"),
  L("q19", "Silk saree", "Kanjivaram silk saree with a wide zari border", "indian", true, "occasion", "jewel"),
  L("q20", "Block print & denim", "Indigo block-print kurta worn over straight jeans", "fusion", false, "casual", "earthy"),
  L("q21", "Nehru jacket", "Textured Nehru jacket over a crisp shirt and trousers", "fusion", false, "smart", "earthy"),
];

/** Every look that can be shown (validate answers against this). */
export const ALL_QUIZ_LOOKS: QuizLook[] = [...QUIZ_LOOKS, ...QUIZ_LOOKS_INDIAN];

/** Which default look each Indian look replaces (same formality band where it matters, keeps 16 looks). */
const SWAPS: Record<string, string> = { q14: "q17", q16: "q18", q12: "q19", q13: "q20", q10: "q21" };

/** The 16 looks to show: Western-led by default; with Indian wear on, five Indian/fusion looks swap in. */
export function quizLooksFor(indianWear: boolean): QuizLook[] {
  if (!indianWear) return QUIZ_LOOKS;
  const byId = new Map(QUIZ_LOOKS_INDIAN.map((l) => [l.id, l]));
  return QUIZ_LOOKS.map((l) => (SWAPS[l.id] ? byId.get(SWAPS[l.id])! : l));
}

export type QuizAnswer = { lookId: string; liked: boolean };

const label = {
  western: "Western",
  indian: "Indian",
  fusion: "Indo-western fusion",
  casual: "relaxed, casual",
  smart: "smart, polished",
  formal: "formal, tailored",
  occasion: "dressy, occasion",
  neutral: "soft neutrals (ivory, stone, sand)",
  earthy: "earthy tones (camel, olive, indigo)",
  jewel: "rich colour (emerald, cobalt, rust)",
  pastel: "pastels and prints",
  monochrome: "monochrome (black, charcoal, white)",
} as const;

function rank<K extends string>(answers: { look: QuizLook; liked: boolean }[], key: (l: QuizLook) => K) {
  const score = new Map<K, { like: number; seen: number }>();
  for (const a of answers) {
    const k = key(a.look);
    const s = score.get(k) ?? { like: 0, seen: 0 };
    s.seen++;
    if (a.liked) s.like++;
    score.set(k, s);
  }
  return [...score.entries()]
    .map(([k, s]) => ({ k, ratio: s.like / s.seen, like: s.like }))
    .sort((a, b) => b.ratio - a.ratio || b.like - a.like || (a.k < b.k ? -1 : 1));
}

function joinList(xs: string[]) {
  return xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

/** Deterministic starter taste profile from quiz answers. Same answers → same text. */
export function seedTasteProfile(answers: QuizAnswer[]): string {
  const byId = new Map(ALL_QUIZ_LOOKS.map((l) => [l.id, l]));
  const rows = answers.flatMap((a) => {
    const look = byId.get(a.lookId);
    return look ? [{ look, liked: a.liked }] : [];
  });
  if (rows.length === 0) return "";
  const liked = rows.filter((r) => r.liked);
  if (liked.length === 0) {
    return "Starter profile (style quiz): none of the sample looks landed. Treat taste as unknown and learn from feedback; keep suggestions simple and versatile.";
  }
  const out: string[] = ["Starter profile (from the style quiz)."];

  // Tradition is only worth a line when Indian or fusion looks were part of the quiz.
  if (rows.some((r) => r.look.tradition !== "western")) {
    const trad = rank(rows, (l) => l.tradition).filter((t) => t.like > 0);
    const tradTop = trad.filter((t) => t.ratio >= 0.5).map((t) => label[t.k]);
    out.push(
      tradTop.length >= 2
        ? `Comfortable across ${joinList(tradTop)} wardrobes.`
        : `Leans ${label[(trad[0] ?? { k: "western" }).k]}.`,
    );
  }

  const boldRows = rows.filter((r) => r.look.bold);
  const quietRows = rows.filter((r) => !r.look.bold);
  const boldRatio = boldRows.length ? boldRows.filter((r) => r.liked).length / boldRows.length : 0;
  const quietRatio = quietRows.length ? quietRows.filter((r) => r.liked).length / quietRows.length : 0;
  out.push(
    Math.abs(boldRatio - quietRatio) < 0.2
      ? "Mixes quiet basics with the occasional statement piece."
      : boldRatio > quietRatio
        ? "Enjoys bold, statement pieces: colour, embellishment and strong silhouettes."
        : "Prefers minimal, quiet pieces with clean lines and little ornament.",
  );

  const form = rank(rows, (l) => l.formality).filter((f) => f.like > 0 && f.ratio >= 0.5);
  if (form.length) out.push(`Most at home in ${joinList(form.slice(0, 2).map((f) => label[f.k]))} dressing.`);

  const pal = rank(rows, (l) => l.palette).filter((p) => p.like > 0);
  if (pal.length) out.push(`Palette: ${joinList(pal.slice(0, 2).map((p) => label[p.k]))}.`);

  out.push(`Liked: ${liked.map((r) => r.look.title).join(", ")}.`);
  const disliked = rows.filter((r) => !r.liked);
  if (disliked.length) out.push(`Less keen on: ${disliked.map((r) => r.look.title).join(", ")}.`);
  return out.join(" ");
}
