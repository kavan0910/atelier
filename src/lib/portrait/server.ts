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
import { readBestPhotos } from "./best-shape-photos";
import { readHairPhoto, readHairSource, type HairSourceFrom } from "./hair-source";
import type { HairDeps, HairSourcePath } from "./hair-service";
import { getProfile } from "@/lib/auth/profile";
import type { BestPhotoPaths, BestShapeDeps } from "./best-shape-service";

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

/** The person's best-shape photos folder (see ./best-shape-photos.ts), inside their own upload folder. */
export const bestShapeDir = (userId: string) => path.join(resolveData(userUploadsRel(userId)), "best-shape");

/** DATA_DIR-relative paths and sizes of the person's best-shape photos. */
export async function bestShapePhotoPaths(userId: string): Promise<BestPhotoPaths> {
  const idx = await readBestPhotos(bestShapeDir(userId));
  const rel = (file: string) => path.posix.join(userUploadsRel(userId), "best-shape", file);
  return Object.fromEntries(Object.entries(idx).map(([k, e]) => [k, { path: rel(e.file), width: e.width, height: e.height }]));
}

export function appBestShapeDeps(): BestShapeDeps {
  return { ...appPortraitDeps(), bestPhotos: bestShapePhotoPaths };
}

/** The person's hair crop folder (see ./hair-source.ts), inside their own upload folder. */
export const hairDir = (userId: string) => path.join(resolveData(userUploadsRel(userId)), "hair");

export async function hairSourcePath(userId: string): Promise<HairSourcePath> {
  const e = await readHairSource(hairDir(userId));
  return e ? { path: path.posix.join(userUploadsRel(userId), "hair", e.file), width: e.width, height: e.height } : null;
}

export function appHairDeps(): HairDeps {
  return { ...appPortraitDeps(), hairSource: hairSourcePath };
}

/**
 * The photos a hair crop can be cut from, best first: the photo added in the hairstyles sheet itself, then a close face
 * photo, then the avatar's front photo, and only as a last resort the best-shape front photo (no need to send a
 * bare-chested photo to try a haircut). Existing photos are only read, never written.
 */
export async function hairCandidates(userId: string): Promise<{ from: HairSourceFrom; path: string }[]> {
  const profile = getProfile(userId);
  const out: { from: HairSourceFrom; path: string }[] = [];
  const own = await readHairPhoto(hairDir(userId));
  if (own) out.push({ from: "own", path: path.posix.join(userUploadsRel(userId), "hair", own.file) });
  const face = profile.facePhotos?.at(-1);
  if (face) out.push({ from: "face", path: face });
  if (profile.bodyPhotos?.front) out.push({ from: "front", path: profile.bodyPhotos.front });
  const best = (await bestShapePhotoPaths(userId)).front;
  if (best) out.push({ from: "best", path: best.path });
  return out;
}
