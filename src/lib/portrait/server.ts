import "server-only";
/** App wiring for the portrait service: real DB, disk, sharp. Shares the try-on loaders and the render folder logic. */
import { db } from "@/lib/db/client";
import { geminiCheapModel, geminiPortraitAngleModel, geminiPortraitModel } from "@/lib/ai/config";
import { dailyLimit } from "@/lib/tryon/core";
import { exists, loadStoredImage, prepareForAi, saveRender } from "@/lib/tryon/server";
import { z } from "zod";
import { generateObject } from "@/lib/ai/provider";
import { expectedFacing, FACING_QUESTION, shouldFlip, type Angle, type Facing } from "./core";
import type { PortraitDeps } from "./service";
import path from "node:path";
import { resolveData } from "@/lib/server/paths";
import { userUploadsRel } from "@/lib/wardrobe/storage";
import { readIndex } from "./capture-store";
import { mirrorImage, thumbnail } from "./mirror";

/** The person's guided capture folder (frames and index.json), inside their own upload folder. */
export const capturesDir = (userId: string) => path.join(resolveData(userUploadsRel(userId)), "profile", "captures");

const FacingSchema = z.object({ facing: z.enum(["left", "right", "camera", "away", "unknown"]) });

/**
 * Ask the cheapest vision model (GEMINI_CHEAP_MODEL) which way a side or three-quarter render faces, from a 256px
 * thumbnail, with a one-call budget (no retry); flip the render when it faces the wrong edge. Only rendered frames
 * are checked: a mirrored frame comes from a checked one.
 */
async function orient(data: Buffer, mediaType: string, angle: Angle): Promise<Buffer> {
  if (!expectedFacing(angle)) return data;
  try {
    const small = await thumbnail(data, 256);
    const res = await generateObject({
      task: "facing",
      prefer: "gemini",
      model: geminiCheapModel(),
      retries: 0,
      system: "You look at fashion photos and answer one question about pose direction. Reply with JSON only.",
      schema: FacingSchema,
      schemaName: "portrait_facing",
      maxTokens: 50,
      parts: [
        { type: "text", text: FACING_QUESTION },
        { type: "image", mediaType: "image/jpeg", data: small.toString("base64") },
      ],
    });
    const seen: Facing = res?.facing ?? "unknown";
    if (!shouldFlip(angle, seen)) return data;
    return (await mirrorImage(data, mediaType)).data;
  } catch (e) {
    console.warn("[portrait] facing check skipped:", e instanceof Error ? e.message : e);
    return data;
  }
}

export function appPortraitDeps(): PortraitDeps {
  return {
    db,
    loadImage: loadStoredImage,
    prepare: prepareForAi,
    saveRender: (userId, key, data, mediaType) => saveRender(userId, key, data, mediaType, "portrait"),
    exists,
    now: Date.now,
    limit: dailyLimit(),
    model: geminiPortraitModel(),
    angleModel: geminiPortraitAngleModel(),
    env: process.env,
    orient,
    mirror: mirrorImage,
    loadCaptures: async (userId) => (await readIndex(capturesDir(userId))).current?.frames ?? [],
  };
}
