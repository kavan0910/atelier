/**
 * Pure stylist types. No server-only imports here: these are shared by the rules engine,
 * the heuristic composer, tests, evals and the Today client.
 */
import type {
  CategoryGroup,
  Color,
  LaundryState,
  LookTier,
  RecommendationContext,
  Settings,
} from "../db/schema";

export type { LookTier };

/** The subset of an `items` row the stylist needs. Rows from Drizzle satisfy this structurally. */
export type StylistItem = {
  id: string;
  name: string;
  categoryGroup: CategoryGroup;
  category: string;
  subcategory?: string | null;
  colors: Color[];
  pattern?: string | null;
  fabric?: string | null;
  warmth: number; // 1..5
  formality: number; // 1..5
  seasons?: string[];
  occasions?: string[];
  embellishment?: string[];
  setId?: string | null;
  metalTone?: string | null;
  statementLevel?: number | null;
  laundry: LaundryState;
  wornAt?: number | null; // epoch ms
  wearCount?: number;
  cooldownDays?: number | null;
  cutoutImage?: string | null;
  originalImage?: string | null;
};

export type Weather = NonNullable<RecommendationContext["weather"]>;

export type StylistContext = {
  date: string; // YYYY-MM-DD (local)
  occasion: string;
  weather?: Weather | null;
  /**
   * Seen-by memory hook (Phase 3). Names/ids of people expected today.
   * Accepted and typed now; the filter is a deliberate no-op until Phase 3.
   */
  attendees?: string[];
  /**
   * Effective "Include Indian wear" (see wardrobe/indian-wear.ts). false = ethnic groups and Indian shoes/jewellery
   * are left out of candidates. Undefined = no filtering (tests, legacy callers); the app always passes it.
   */
  indianWear?: boolean;
};

export type WearRecord = { itemIds: string[]; wornOn: string /* YYYY-MM-DD */; attendees?: string[] };

export type CooldownOverrides = Settings["cooldownOverrides"];

export type ComposedLook = { tier: LookTier; itemIds: string[]; reason: string };

/** Pair affinity: key is `${a}|${b}` with a < b. */
export type PairScoreMap = Map<string, number>;

export const TIERS: readonly LookTier[] = ["safe", "elevated", "wildcard"] as const;
