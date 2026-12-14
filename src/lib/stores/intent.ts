/**
 * "What are you looking for?" (pure): the owner's own words ("a few t-shirts, maybe navy, under ₹1500, no jackets")
 * turned into what ranking and search can act on: kinds of piece to put first, kinds to leave out, colours and a
 * price ceiling. Anything it can't read stays in the text, which the AI search gets as written (cleaned).
 */
import type { CategoryGroup, Color } from "@/lib/db/schema";
import { colorFamily, type ColorFamily } from "@/lib/wardrobe/color";
import { guessColors } from "./discover";

export type IntentTarget = {
  /** Plural label for copy and search queries ("t-shirts"). */
  label: string;
  categoryGroup: CategoryGroup;
  /** Matches a product's name or category; null = any piece in the group ("tops"). */
  match: RegExp | null;
};

export type ShopIntent = {
  text: string;
  wants: IntentTarget[];
  avoids: IntentTarget[];
  colors: { name: string; family: ColorFamily }[];
  maxPrice: number | null;
};

const T = /(?<![a-z])(?:t-?shirts?|t shirts?|tees?|tshirts?)(?![a-z])/i;
const KINDS: { re: RegExp; label: string; group: CategoryGroup; match: RegExp | null }[] = [
  { re: T, label: "t-shirts", group: "top", match: T },
  { re: /\bpolos?\b/i, label: "polos", group: "top", match: /\bpolos?\b/i },
  { re: /\b(hoodies?|sweatshirts?)\b/i, label: "hoodies and sweatshirts", group: "top", match: /\b(hoodies?|sweatshirts?)\b/i },
  { re: /\b(sweaters?|jumpers?|knits?|knitwear|cardigans?|pullovers?)\b/i, label: "sweaters", group: "top", match: /\b(sweaters?|jumpers?|knit\w*|cardigans?|pullovers?)\b/i },
  { re: /(?<!\bt[- ]?|over)\bshirts?\b/i, label: "shirts", group: "top", match: /(?<!\bt[- ]?|over|sweat)\bshirts?\b/i },
  { re: /\bovershirts?\b|\bshackets?\b/i, label: "overshirts", group: "outerwear", match: /\bovershirts?\b|\bshackets?\b/i },
  { re: /\b(blouses?)\b/i, label: "blouses", group: "top", match: /\bblouses?\b/i },
  { re: /\btops\b/i, label: "tops", group: "top", match: null },
  { re: /\b(jeans|denims?)\b/i, label: "jeans", group: "bottom", match: /\b(jeans?|denims?)\b/i },
  { re: /\b(chinos?)\b/i, label: "chinos", group: "bottom", match: /\bchinos?\b/i },
  { re: /\b(joggers?|track ?pants?|sweatpants?)\b/i, label: "joggers", group: "bottom", match: /\b(joggers?|track ?pants?|sweatpants?)\b/i },
  { re: /\bshorts\b/i, label: "shorts", group: "bottom", match: /\bshorts?\b/i },
  { re: /\b(skirts?)\b/i, label: "skirts", group: "bottom", match: /\bskirts?\b/i },
  { re: /\b(trousers?|pants?|bottoms?|cargos?)\b/i, label: "trousers", group: "bottom", match: null },
  { re: /\b(dress(es)?|jumpsuits?|co-?ords?)\b/i, label: "dresses", group: "one_piece", match: null },
  { re: /\b(jackets?|blazers?|coats?|parkas?|outerwear|bombers?)\b/i, label: "jackets", group: "outerwear", match: null },
  { re: /\b(sneakers?|shoes?|trainers?|loafers?|boots?|sandals?|heels?|footwear)\b/i, label: "shoes", group: "footwear", match: null },
  { re: /\b(kurta sets?|kurta pyjamas?)\b/i, label: "kurta sets", group: "ethnic_set", match: null },
  { re: /\b(kurtas?|kurtis?)\b/i, label: "kurtas", group: "ethnic_top", match: null },
  { re: /\b(sarees?|saris?)\b/i, label: "sarees", group: "drape", match: null },
  { re: /\b(bags?|totes?|backpacks?)\b/i, label: "bags", group: "bag", match: null },
  { re: /\b(watch|watches)\b/i, label: "watches", group: "watch", match: null },
  { re: /\b(belts?|caps?|hats?|scarf|scarves|sunglasses)\b/i, label: "accessories", group: "accessory", match: null },
  { re: /\b(activewear|gym wear|workout|sports? wear)\b/i, label: "activewear", group: "activewear", match: null },
];

const NEGATION = /\b(no|not|without|avoid|except|skip|don'?t|dont|never|enough|have plenty|stop)\b/i;
const PRICE = /\b(?:under|below|less than|max(?:imum)?|up ?to|within|budget(?: of)?)\s*(?:rs\.?|inr|cad|c?\$|₹)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k\b)?/i;

/** Read the owner's request. Empty/blank text → null. */
export function parseIntent(raw: string | null | undefined): ShopIntent | null {
  const text = cleanIntent(raw);
  if (!text) return null;
  const wants: IntentTarget[] = [], avoids: IntentTarget[] = [];
  const colors: ShopIntent["colors"] = [];
  // Clause by clause, so "t-shirts, no jackets" wants tees and leaves jackets out.
  for (const clause of text.split(/[,.;!\n]+|\bbut\b|\band no\b/i)) {
    const neg = NEGATION.test(clause);
    let rest = clause;
    for (const k of KINDS) {
      if (!k.re.test(rest)) continue;
      rest = rest.replace(new RegExp(k.re.source, "gi"), " "); // "t-shirts" shouldn't also count as "shirts"
      const list = neg ? avoids : wants;
      if (!list.some((t) => t.label === k.label)) list.push({ label: k.label, categoryGroup: k.group, match: k.match });
    }
    if (!neg)
      for (const c of guessColors(clause)) {
        const family = colorFamily(c.hex);
        if (family && !colors.some((x) => x.name === c.name)) colors.push({ name: c.name, family });
      }
  }
  const p = PRICE.exec(text);
  const maxPrice = p ? Number(p[1].replace(/,/g, "")) * (p[2] ? 1000 : 1) : null;
  return { text, wants, avoids, colors, maxPrice: maxPrice && maxPrice > 0 ? maxPrice : null };
}

/** Trimmed, one line, at most 200 characters, with emails, links and long numbers (phones, cards) removed. */
export function cleanIntent(raw: string | null | undefined): string {
  return (raw ?? "")
    .replace(/\S+@\S+/g, " ")
    .replace(/\bhttps?:\/\/\S+/gi, " ")
    .replace(/\+?\d[\d\s-]{8,}\d/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

type Piece = { name: string; category: string; categoryGroup: CategoryGroup; colors?: Color[] };

/** How a piece fits the request: "exact" (named kind), "group" (right group, e.g. a shirt when tops were asked), or null. */
export function intentMatch(p: Piece, targets: readonly IntentTarget[]): "exact" | "group" | null {
  let best: "exact" | "group" | null = null;
  const text = `${p.name} ${p.category}`;
  for (const t of targets) {
    if (t.match) {
      if (t.match.test(text)) return "exact";
      if (t.categoryGroup === p.categoryGroup) best = "group";
    } else if (t.categoryGroup === p.categoryGroup) return "exact";
  }
  return best;
}

/** One line for the AI search brief and the UI: "t-shirts and jeans, in navy or olive, under 1500". */
export function intentSummary(i: ShopIntent): string {
  const parts: string[] = [];
  if (i.wants.length) parts.push(joinOr(i.wants.map((w) => w.label), "and"));
  if (i.colors.length) parts.push(`in ${joinOr(i.colors.map((c) => c.name), "or")}`);
  if (i.maxPrice != null) parts.push(`under ${i.maxPrice}`);
  if (i.avoids.length) parts.push(`no ${joinOr(i.avoids.map((a) => a.label), "or")}`);
  return parts.join(", ");
}

const joinOr = (xs: string[], word: string) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} ${word} ${xs.at(-1)}`);
