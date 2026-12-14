/** Client-safe shapes for the Shop "Your stores" section. */
import type { CategoryGroup, Color, StoreStatus } from "../db/schema";

export type PickDTO = {
  id: string;
  url: string;
  name: string;
  brand: string | null;
  image: string | null;
  price: number | null;
  mrp: number | null;
  currency: string | null;
  priceVerified: boolean;
  categoryGroup: CategoryGroup;
  category: string;
  colors: Color[];
  reason: string;
  score: number;
  discountPct: number | null;
  /** How many owned pieces this goes with. */
  goesWith: number;
  history: { price: number; checkedAt: number }[];
};

export type StoreDTO = {
  id: string;
  name: string;
  domain: string;
  currency: string;
  paused: boolean;
  status: StoreStatus;
  lastError: string | null;
  lastRefreshedAt: number | null;
  /** Clothing store, or a fragrance / caps site (Shop extras). */
  kind: "clothing" | "fragrance" | "caps";
  picks: PickDTO[];
};

export type StoresData = {
  now: number;
  /** null when a Gemini or Anthropic key is set, else the message to show. */
  aiMissing: string | null;
  stores: StoreDTO[];
  suggestions: { name: string; domain: string }[];
  usage: { usedToday: number; dailyLimit: number };
  /** Department searched: chosen on Shop, or inferred from the body frame until then. */
  department: { value: "men" | "women" | "all"; chosen: boolean };
  /** "What are you looking for?": the owner's words and how Atelier read them (null = no request). */
  intent: { text: string; summary: string } | null;
  /** Shop extras: the most a fragrance or cap pick may cost right now (kind ceiling or remaining budget). */
  extras: { currency: "INR" | "CAD"; caps: Record<"fragrance" | "caps", number> & { designer: number }; maxStores: number };
  /** Clothing stores you can keep. */
  maxStores: number;
  /** Perfumes you own (Fragrance picks are additions to these). */
  fragrances: import("@/lib/fragrance/core").FragranceEntry[];
};
