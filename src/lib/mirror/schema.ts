/** Mirror-check critique shape. Pure (safe on the client for types). */
import { z } from "zod";
import { plainCopy } from "../copy";

/** What the model must return. Kept flat and transform-free so every provider can turn it into JSON Schema. */
export const CritiqueSchema = z.object({
  verdict: z.string().describe("One sentence overall verdict in a kind, specific stylist voice."),
  score: z.number().describe("Overall score from 1 (rethink) to 10 (perfect for the day)."),
  works: z.array(z.string()).describe("2–4 specific things that work."),
  fixes: z
    .array(
      z.object({
        suggestion: z.string().describe("A concrete change, e.g. 'Swap the black sneakers for the tan loafers'."),
        why: z.string().describe("Short reason tied to the occasion, weather, proportion or colour."),
        itemIds: z.array(z.string()).describe("IDs from the candidate list that this fix uses (empty if none)."),
      }),
    )
    .describe("0–3 concrete fixes, using pieces from the wardrobe candidates where possible."),
  fit: z.array(z.string()).describe("Fit and proportion notes (hems, sleeve length, tuck, silhouette)."),
  grooming: z.array(z.string()).describe("Grooming and accessory tips."),
});

export type RawCritique = z.infer<typeof CritiqueSchema>;

export type CritiqueFix = { suggestion: string; why: string; itemIds: string[] };
export type Critique = {
  verdict: string;
  score: number; // integer 1..10
  works: string[];
  fixes: CritiqueFix[];
  fit: string[];
  grooming: string[];
};

const clean = (s: unknown, max = 280) => (typeof s === "string" ? plainCopy(s).slice(0, max) : "");
const list = (a: unknown, n: number, max = 220) =>
  (Array.isArray(a) ? a : [])
    .map((s) => clean(s, max))
    .filter(Boolean)
    .slice(0, n);

/**
 * Defensive post-processing of whatever the model returned: clamp the score to an integer 1–10, trim lists,
 * and drop item IDs that are not in the candidate list (models invent IDs).
 */
export function normaliseCritique(raw: RawCritique, candidateIds: Iterable<string>): Critique {
  const allowed = new Set(candidateIds);
  const n = Number(raw.score);
  const score = Number.isFinite(n) ? Math.min(10, Math.max(1, Math.round(n))) : 5;
  return {
    verdict: clean(raw.verdict) || "A solid base. A couple of small changes would sharpen it.",
    score,
    works: list(raw.works, 4),
    fixes: (Array.isArray(raw.fixes) ? raw.fixes : [])
      .map((f) => ({
        suggestion: clean(f?.suggestion),
        why: clean(f?.why),
        itemIds: [...new Set((Array.isArray(f?.itemIds) ? f.itemIds : []).filter((id) => typeof id === "string" && allowed.has(id)))].slice(0, 4),
      }))
      .filter((f) => f.suggestion)
      .slice(0, 3),
    fit: list(raw.fit, 4),
    grooming: list(raw.grooming, 4),
  };
}
