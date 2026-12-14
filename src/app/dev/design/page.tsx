import type { Metadata } from "next";
import { StudioTransitionProvider } from "@/components/shell/curtain";
import { DesignLab } from "./design-lab";

export const metadata: Metadata = { title: "Design system, Atelier", robots: { index: false } };

/**
 * The living style page: every token, type role, studio component and primitive in both themes.
 * Screen engineers copy from here. Source of truth for meaning: docs/DESIGN.md.
 */
export default function DesignPage() {
  return (
    <StudioTransitionProvider>
      <div id="content">
        <DesignLab />
      </div>
    </StudioTransitionProvider>
  );
}
