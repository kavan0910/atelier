import type { Metadata } from "next";
import { StageLab } from "./stage-lab";

export const metadata: Metadata = { title: "Portrait lab, Atelier", robots: { index: false } };

/** Dev playground for the photo-real portrait viewer (demo frames, every state) and the clothing rail. */
export default function DevStagePage() {
  return <StageLab />;
}
