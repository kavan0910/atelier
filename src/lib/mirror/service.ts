import "server-only";
/**
 * Mirror check: selfie in today's outfit → stylist critique via `generateObject({ task: "critique" })`.
 * The selfie is processed in memory and NOT stored unless the user explicitly asks ("save to history").
 */
import { AiRequestError, AiResponseError, AiUnavailableError, generateObject } from "@/lib/ai/provider";
import type { RecommendationContext } from "@/lib/db/schema";
import type { Db } from "@/lib/wardrobe/core";
import { getItems, getOwnedCleanItems } from "@/lib/wardrobe/core";
import { InFlight } from "@/lib/tryon/core";
import { CritiqueSchema, normaliseCritique, type Critique } from "./schema";
import { MIRROR_SYSTEM, buildMirrorPrompt, type PromptItem } from "./prompt";

export type MirrorDeps = {
  db: Db;
  /** Re-encode the selfie: bake orientation, strip EXIF/GPS, cap size. Returns JPEG bytes. */
  sanitize: (bytes: Buffer) => Promise<Buffer>;
  /** Persist (only when asked). Returns the DATA_DIR-relative image path. */
  saveToHistory: (userId: string, jpeg: Buffer, critique: Critique, meta: { occasion?: string | null; itemIds: string[] }) => Promise<string>;
};

export type MirrorInput = {
  photo: Buffer;
  itemIds: string[];
  occasion?: string | null;
  weather?: RecommendationContext["weather"] | null;
  save?: boolean;
};

export type CandidateDTO = { id: string; name: string; category: string; categoryGroup: string; imagePath: string | null; colors: { name: string; hex: string }[] };

export type MirrorResult = {
  critique: Critique;
  /** Pieces referenced by the fixes (so the UI can show thumbnails). */
  candidates: CandidateDTO[];
  savedPath: string | null;
};

export type MirrorErrorCode = "no-provider" | "bad-photo" | "busy" | "failed";
export class MirrorError extends Error {
  constructor(
    readonly code: MirrorErrorCode,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "MirrorError";
  }
}

const g = globalThis as unknown as { __atelierMirrorInFlight?: InFlight };
const inFlight = g.__atelierMirrorInFlight ?? (g.__atelierMirrorInFlight = new InFlight());

const toPrompt = (i: { id: string; name: string; categoryGroup: PromptItem["categoryGroup"]; category: string; colors: PromptItem["colors"]; pattern: string | null }): PromptItem => ({
  id: i.id,
  name: i.name,
  categoryGroup: i.categoryGroup,
  category: i.category,
  colors: i.colors ?? [],
  pattern: i.pattern,
});

export async function runMirrorCheck(deps: MirrorDeps, userId: string, input: MirrorInput): Promise<MirrorResult> {
  let jpeg: Buffer;
  try {
    jpeg = await deps.sanitize(input.photo);
  } catch {
    throw new MirrorError("bad-photo", "That file doesn't look like a photo we can read.", 415);
  }

  if (!inFlight.tryAcquire(userId)) throw new MirrorError("busy", "A mirror check is already running.", 429);
  try {
    const look = getItems(deps.db, userId, [...new Set(input.itemIds)].slice(0, 20)).map(toPrompt);
    const pool = getOwnedCleanItems(deps.db, userId);
    const candidates = pool.map(toPrompt);
    const candidateIds = new Set([...candidates.map((c) => c.id), ...look.map((l) => l.id)]);

    let raw;
    try {
      raw = await generateObject({
        task: "critique",
        system: MIRROR_SYSTEM,
        cacheSystem: true,
        schema: CritiqueSchema,
        schemaName: "mirror_critique",
        maxTokens: 1200,
        parts: [
          { type: "text", text: buildMirrorPrompt({ look, candidates, occasion: input.occasion, weather: input.weather }) },
          { type: "image", mediaType: "image/jpeg", data: jpeg.toString("base64") },
        ],
      });
    } catch (e) {
      if (e instanceof AiUnavailableError) throw new MirrorError("no-provider", "Mirror check needs a Gemini or Anthropic key. Either one works: add one in Me → AI.", 503);
      if (e instanceof AiRequestError && e.kind === "rate_limit") throw new MirrorError("failed", "The stylist is busy. Try again in a minute.", 503);
      if (e instanceof AiRequestError && e.kind === "billing") throw new MirrorError("failed", "The AI account has no credit left. Add credit or turn on billing, then try again.", 402);
      if (e instanceof AiRequestError && e.kind === "auth") throw new MirrorError("no-provider", "The AI key was rejected. Check your key in Me → AI.", 503);
      if (e instanceof AiResponseError) throw new MirrorError("failed", "The stylist couldn't read that photo. Try a brighter, full-length shot.", 502);
      console.error("[mirror]", e);
      throw new MirrorError("failed", "The stylist didn't respond. Try again in a minute.", 502);
    }

    // Validate again on our side: providers differ in how strictly they honour the schema.
    const parsed = CritiqueSchema.safeParse(raw);
    if (!parsed.success) throw new MirrorError("failed", "The stylist's answer came back garbled. Try again.", 502);
    const critique = normaliseCritique(parsed.data, candidateIds);

    const referenced = new Set(critique.fixes.flatMap((f) => f.itemIds));
    const byId = new Map(pool.map((i) => [i.id, i]));
    for (const i of getItems(deps.db, userId, [...referenced].filter((id) => !byId.has(id)))) byId.set(i.id, i);
    const refs: CandidateDTO[] = [...referenced].flatMap((id) => {
      const i = byId.get(id);
      return i ? [{ id: i.id, name: i.name, category: i.category, categoryGroup: i.categoryGroup, imagePath: i.cutoutImage ?? i.originalImage, colors: i.colors ?? [] }] : [];
    });

    const savedPath = input.save ? await deps.saveToHistory(userId, jpeg, critique, { occasion: input.occasion, itemIds: input.itemIds }) : null;
    return { critique, candidates: refs, savedPath };
  } finally {
    inFlight.release(userId);
  }
}
