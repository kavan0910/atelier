import { describe, expect, it, vi } from "vitest";
import { createGeminiAdapter, type GeminiClient } from "./gemini";
import type { AiPart } from "./types";

const img: AiPart & { type: "image" } = { type: "image", mediaType: "image/jpeg", data: "AAAA" };
const imageResponse = { candidates: [{ finishReason: "STOP", content: { parts: [{ inlineData: { data: "AAAA", mimeType: "image/png" } }] } }] };

describe("Gemini image size", () => {
  const make = () => {
    const generateContent = vi.fn().mockResolvedValue(imageResponse);
    const adapter = createGeminiAdapter({ models: { generateContent } } as unknown as GeminiClient, { env: {}, retry: { sleep: async () => {} } });
    return { generateContent, adapter };
  };

  it("portrait renders pass the requested size (2K for the zoomable viewer)", async () => {
    const { generateContent, adapter } = make();
    await adapter.generatePortrait({ parts: [{ type: "text", text: "go" }, img], imageSize: "2K" });
    expect(generateContent.mock.calls[0][0].config.imageConfig).toEqual({ imageSize: "2K", aspectRatio: "3:4" });
  });

  it("defaults stay 1K for portraits and try-on", async () => {
    const { generateContent, adapter } = make();
    await adapter.generatePortrait({ parts: [{ type: "text", text: "go" }, img] });
    await adapter.generateTryOn({ person: img, garments: [{ image: img, description: "shirt", categoryGroup: "top" }] });
    expect(generateContent.mock.calls[0][0].config.imageConfig.imageSize).toBe("1K");
    expect(generateContent.mock.calls[1][0].config.imageConfig).toEqual({ imageSize: "1K" });
  });

  it("try-on can ask for a larger size", async () => {
    const { generateContent, adapter } = make();
    await adapter.generateTryOn({ person: img, garments: [{ image: img, description: "shirt", categoryGroup: "top" }], imageSize: "2K" });
    expect(generateContent.mock.calls[0][0].config.imageConfig).toEqual({ imageSize: "2K" });
  });
});
