import { HangerGlyph } from "@/components/studio";

/** Loading the wardrobe: the page name and two empty rails of bare hangers, so the layout does not jump. */
export function WardrobeLoading() {
  return (
    <main className="w-full pb-24 pt-6 md:pt-10" aria-busy="true">
      <div className="px-4 md:px-10">
        <p className="hud">Loading pieces</p>
        <h1 className="display mt-2 text-hero text-ink">Wardrobe</h1>
      </div>
      <div role="status" aria-label="Loading wardrobe" className="mt-14 flex flex-col gap-14">
        {[0, 1].map((r) => (
          <div key={r} aria-hidden>
            <div className="mx-4 h-9 w-40 rounded-pin bg-surface-2 md:mx-10" />
            <div className="relative mt-5 overflow-hidden px-4 md:px-10">
              <div className="absolute inset-x-4 top-[6px] h-[2px] bg-line-strong md:inset-x-10" />
              <div className="flex gap-2">
                {Array.from({ length: 9 }, (_, i) => (
                  <div key={i} className="w-[132px] shrink-0 md:w-[160px]">
                    <HangerGlyph className="mx-auto text-line-strong" />
                    <div className="mx-auto -mt-1 h-[180px] w-3/4 animate-pulse rounded-b-[6px] bg-surface-2 motion-reduce:animate-none" style={{ animationDelay: `${i * 80}ms` }} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
