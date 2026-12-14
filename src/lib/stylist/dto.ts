/** JSON shapes returned by /api/looks and consumed by the Today client. Pure; safe on the client. */
import type { CategoryGroup, Color, LookTier, RecommendationContext } from "../db/schema";

export type LookItemDTO = {
  id: string;
  name: string;
  categoryGroup: CategoryGroup;
  category: string;
  colors: Color[];
  pattern: string | null;
  imageUrl: string | null;
};

export type LookDTO = { id: string; tier: LookTier; reason: string; itemIds: string[]; items: LookItemDTO[] };

export type LooksBatchDTO = {
  status: "ok" | "insufficient";
  batchId: string | null;
  context: RecommendationContext;
  looks: LookDTO[];
  source: "claude" | "heuristic" | null;
  /** Owned items, and how many survived today's filters. */
  stats: { owned: number; candidates: number };
  /** Human-readable hint when status is "insufficient". */
  message?: string;
  /** A quick draft: the AI looks for this occasion are still being composed. */
  draft?: boolean;
};

/** Browser URL for a stored image path: demo assets as-is, everything else through /api/files. */
export function imageUrlFor(path: string | null | undefined): string | null {
  if (!path) return null;
  if (path.startsWith("/demo/")) return path;
  return `/api/files/${path.replace(/^\/+/, "")}`;
}
