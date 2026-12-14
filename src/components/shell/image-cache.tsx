"use client";
import { useEffect } from "react";
import { registerRenderCache } from "@/components/portrait/render-cache";

/** Registers /sw.js on every signed-in page, so wardrobe photos are kept on the device from the first visit. */
export function ImageCache() {
  useEffect(() => registerRenderCache(), []);
  return null;
}
