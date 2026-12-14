/**
 * New image renders (portrait angles and try-ons) call a paid image model, so they are opt-in: only an explicit
 * `settings.portraitRenders: true` ("Make new portraits and try-ons" in Me > Settings) allows them. Renders that
 * already exist are always served. Shared by the portrait and try-on services (kept here to avoid an import cycle).
 */
import type { Settings } from "@/lib/db/schema";

export function rendersOn(settings: Settings | null | undefined): boolean {
  return settings?.portraitRenders === true;
}

export const PORTRAIT_RENDERS_OFF = "New portrait renders are off, so only portraits you already have are shown. Turn them on in Me > AI.";
export const TRYON_RENDERS_OFF = "Try-on is off because new renders are off. Turn on “Make new portraits and try-ons” in Me > AI.";
