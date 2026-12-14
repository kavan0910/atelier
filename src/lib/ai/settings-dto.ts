/** Shape returned by GET/PATCH /api/ai. Client-safe (types only) — never includes keys. */
import type { AiStatus, ImageProvider, TextProvider } from "./types";
import type { UsageSummary } from "./usage-summary";

export type PortraitQualityOption = {
  id: "economy" | "best";
  /** Image calls when a look opens (front, plus prefetched neighbours in Best), and for a full turn. */
  perLook: { look: number; fullTurn: number };
  /** Estimated USD for those calls. */
  costUsd: { look: number; fullTurn: number };
  size: "1K" | "2K" | "4K";
};

export type AiSettingsDTO = {
  /** What would serve requests right now, given the saved preferences and the keys available to this account. */
  status: AiStatus;
  keys: {
    /** This person's own saved keys, as hints ("…abcd"), never the keys themselves. */
    saved: Record<"anthropic" | "gemini" | "fashn", string | null>;
    /** Whether the server's own keys (.env.local) can serve this account here: the owner, on the private site only. */
    serverKeys: boolean;
    /** True on the public site, where only people's own keys are ever used. */
    publicSite: boolean;
  };
  preference: { aiProvider: TextProvider | "auto"; tryOnProvider: ImageProvider | "auto"; portraitQuality: "economy" | "best"; portraitRenders: boolean };
  models: {
    anthropic: { reasoning: string; fast: string };
    gemini: { reasoning: string; fast: string; image: string; portrait: string; portraitAngle: string };
  };
  portrait: { options: PortraitQualityOption[] };
  /** This month's AI calls and estimated cost. */
  usage: UsageSummary;
};
