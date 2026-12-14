"use client";
import { LineFigure } from "@/components/portrait/line-figure";
import { PortraitViewer } from "@/components/portrait/portrait-viewer";
import { HudLabel, Stage } from "@/components/studio";
import { Button } from "@/components/ui/button";

const AHEAD = ["Measurements", "Photos and appearance", "Style quiz", "Add your clothes", "Your first looks"];

/**
 * Step 1: the studio before the first sitting. Before there are photos of you, a line-drawn figure stands on the
 * stage; once there are, your portrait does. Beside it, the numbered sequence of the next five steps.
 */
export function Intro({ name, hasPhoto, onBegin }: { name: string; hasPhoto: boolean; onBegin: () => void }) {
  return (
    <main className="min-h-dvh bg-canvas">
      <section
        aria-label="Welcome to Atelier"
        className="mx-auto grid min-h-dvh max-w-[1440px] items-center gap-8 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] md:gap-16 md:px-10 md:py-10"
      >
        <Stage className="flex h-[46dvh] min-h-[320px] items-end justify-center pt-12 pb-[6%] md:h-[min(84dvh,820px)]" label={<HudLabel tone="ink">01 Welcome</HudLabel>}>
          {hasPhoto ? (
            <PortraitViewer itemIds={null} archClassName="w-[min(48vw,220px)] md:w-[min(26vw,380px)]" />
          ) : (
            <LineFigure className="h-full w-auto" />
          )}
        </Stage>

        <div className="max-w-md">
          <HudLabel>Set up</HudLabel>
          <h1 className="display mt-3 text-hero text-ink">{name ? `Welcome, ${name}` : "Welcome"}</h1>
          <p className="mt-4 text-ink-2">Five short steps set up your portrait, your taste and your wardrobe. About 5 minutes. You can skip any step and finish it later in Me.</p>
          <ol className="mt-8 border-t border-line">
            {AHEAD.map((t, i) => (
              <li key={t} className="flex min-h-12 items-center gap-5 border-b border-line text-ink">
                <span className="mono w-6 shrink-0 text-[13px] text-ink-3">{String(i + 2).padStart(2, "0")}</span>
                {t}
              </li>
            ))}
          </ol>
          <Button size="lg" className="mt-8 w-full sm:w-auto" onClick={onBegin}>
            Start setup
          </Button>
        </div>
      </section>
    </main>
  );
}
