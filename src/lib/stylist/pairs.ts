/** Pure pair-affinity helpers (SPEC §8.3). Pairs are stored with a < b. */
import type { PairScoreMap } from "./types";

export type FeedbackKind = "up" | "down" | "skip" | "wore";

export const PAIR_DELTAS: Record<FeedbackKind, number> = { up: 1, wore: 2, down: -1.5, skip: -0.25 };

export function orderedPair(x: string, y: string): [string, string] {
  return x < y ? [x, y] : [y, x];
}

export function pairKey(x: string, y: string): string {
  const [a, b] = orderedPair(x, y);
  return `${a}|${b}`;
}

/** Every unordered pair in a look with the score delta for this feedback kind. */
export function pairDeltas(itemIds: readonly string[], kind: FeedbackKind): { a: string; b: string; delta: number }[] {
  const ids = [...new Set(itemIds)].sort();
  const delta = PAIR_DELTAS[kind];
  const out: { a: string; b: string; delta: number }[] = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) out.push({ a: ids[i], b: ids[j], delta });
  }
  return out;
}

export function toPairMap(rows: readonly { a: string; b: string; score: number }[]): PairScoreMap {
  const m: PairScoreMap = new Map();
  for (const r of rows) m.set(pairKey(r.a, r.b), r.score);
  return m;
}

/** Sum of learned affinity over all pairs in a set of items. */
export function lookPairScore(itemIds: readonly string[], pairs: PairScoreMap | undefined): number {
  if (!pairs || pairs.size === 0) return 0;
  let s = 0;
  for (let i = 0; i < itemIds.length; i++) {
    for (let j = i + 1; j < itemIds.length; j++) s += pairs.get(pairKey(itemIds[i], itemIds[j])) ?? 0;
  }
  return s;
}
