/** Pure roll-up of `ai_usage` rows for the Me usage meter (client-safe types). */
import { estimateCost } from "./pricing";
import type { AiTokenCounts, AiUsageKind } from "./usage";

export type UsageRow = {
  provider: string;
  task: string;
  model: string;
  kind: AiUsageKind;
  imageSize: string | null;
  ok: boolean;
  tokens: AiTokenCounts | null;
  images: number | null;
  searches: number | null;
};

export type UsageLine = { key: string; label: string; calls: number; costUsd: number };

export type UsageSummary = {
  /** Epoch ms of the first day counted (start of this month). */
  since: number;
  images: number;
  textCalls: number;
  failed: number;
  costUsd: number;
  /** Biggest cost first. */
  lines: UsageLine[];
};

const GROUPS: { key: string; label: string; match: (r: UsageRow) => boolean }[] = [
  { key: "portrait", label: "Portrait renders", match: (r) => r.task === "portrait" },
  { key: "sharpen", label: "Sharper portrait frames (2K)", match: (r) => r.task === "portrait-sharpen" },
  { key: "tryon", label: "Try-on renders", match: (r) => r.task === "tryon" },
  { key: "cleanup", label: "Photo clean-ups", match: (r) => r.task === "cleanup" },
  { key: "stylist", label: "Looks from the stylist", match: (r) => r.task === "stylist" },
  { key: "shop", label: "Store searches", match: (r) => r.task === "shop" },
  { key: "match", label: "Product matches", match: (r) => r.task === "match" },
  { key: "tagging", label: "Tagging pieces", match: (r) => r.task === "tagger" || r.task === "outfit-split" },
  { key: "facing", label: "Portrait facing checks", match: (r) => r.task === "facing" },
  { key: "other", label: "Other text (critique, packing, taste, gaps, calendar)", match: () => true },
];

export function summarizeUsage(rows: readonly UsageRow[], since: number, env?: Record<string, string | undefined>): UsageSummary {
  const lines = new Map<string, UsageLine>();
  let images = 0;
  let textCalls = 0;
  let failed = 0;
  let costUsd = 0;
  for (const r of rows) {
    if (!r.ok) {
      failed++;
      continue;
    }
    const cost = estimateCost({ model: r.model, kind: r.kind, ok: r.ok, tokens: r.tokens, imageSize: r.imageSize, searches: r.searches ?? undefined, images: r.images ?? undefined }, env);
    costUsd += cost;
    if (r.kind === "image") images += r.images ?? 1;
    else textCalls++;
    const g = GROUPS.find((x) => x.match(r))!;
    const line = lines.get(g.key) ?? { key: g.key, label: g.label, calls: 0, costUsd: 0 };
    line.calls += r.kind === "image" ? (r.images ?? 1) : 1;
    line.costUsd += cost;
    lines.set(g.key, line);
  }
  return { since, images, textCalls, failed, costUsd, lines: [...lines.values()].sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls) };
}
