import "server-only";
/**
 * One image-model call for the "edit my own photo" features (best shape, hairstyles), with provider failures turned
 * into the same plain messages portraits use. A refusal (a safety block) gets its own message, because "try a clearer
 * photo" would be the wrong advice for it. Throws PortraitError; never returns an empty image.
 */
import { AiRequestError, AiResponseError, AiUnavailableError, generatePortrait, type AiPart } from "@/lib/ai/provider";
import { PORTRAIT_NO_PROVIDER, PortraitError } from "./service";

export type ImageCallMessages = {
  /** Gemini declined (a safety block). */
  declined: string;
  /** No usable image came back. */
  failed: string;
};

export async function callImageModel(
  o: { parts: AiPart[]; model: string; size: "1K" | "2K" | "4K"; aspectRatio: "3:4" | "2:3" | "9:16" | "4:5" | "1:1"; label: string },
  messages: ImageCallMessages,
) {
  let out: Awaited<ReturnType<typeof generatePortrait>>;
  try {
    out = await generatePortrait({ parts: o.parts, aspectRatio: o.aspectRatio, imageSize: o.size, model: o.model, task: "portrait" });
  } catch (e) {
    if (e instanceof AiUnavailableError) throw new PortraitError("no-provider", PORTRAIT_NO_PROVIDER, 503);
    if (e instanceof AiRequestError) {
      if (e.kind === "rate_limit") throw new PortraitError("failed", "Gemini is busy. Try again in a minute.", 503);
      if (e.kind === "auth") throw new PortraitError("no-provider", "The Gemini key was rejected. Check your Gemini key in Me → AI.", 503);
      if (e.kind === "billing") throw new PortraitError("failed", "Your Gemini account has no credit left. Add credit or turn on billing in Google AI Studio, then try again.", 402);
      if (e.kind === "timeout") throw new PortraitError("failed", "That took too long. Try again.", 504);
    }
    if (e instanceof AiResponseError) throw new PortraitError("failed", e.reason === "refusal" ? messages.declined : messages.failed, 502);
    console.error(`[${o.label}]`, e);
    throw new PortraitError("failed", "Gemini didn't respond. Try again in a minute.", 502);
  }
  if (!out?.data?.byteLength) throw new PortraitError("failed", messages.failed, 502);
  return out;
}
