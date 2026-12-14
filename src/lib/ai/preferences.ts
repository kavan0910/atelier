import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import type { ImageProvider, TextProvider } from "./types";

export type AiPrefs = { text: TextProvider | "auto"; image: ImageProvider | "auto" };

/** The user's saved provider preferences (profiles.settings.aiProvider / tryOnProvider), "auto" when unset. */
export function aiPrefs(userId: string): AiPrefs {
  const s = db.select({ settings: schema.profiles.settings }).from(schema.profiles).where(eq(schema.profiles.userId, userId)).get()?.settings;
  return { text: s?.aiProvider ?? "auto", image: s?.tryOnProvider ?? "auto" };
}
