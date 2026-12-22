"use client";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { HOLYDRIP_SOURCE, PANT_SOURCE, styleGuide, type Swatch } from "@/lib/style/holydrip";
import { patchProfile } from "./api";
import type { AppearanceState, ClientProfile } from "./types";

function Swatches({ label, items, muted }: { label: string; items: Swatch[]; muted?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="hud">{label}</p>
      <ul className="mt-2 flex flex-wrap gap-2">
        {items.map((s) => (
          <li key={s.name} className={`flex items-center gap-2 rounded-full border border-line py-1 pr-3 pl-1 text-small ${muted ? "text-ink-3" : "text-ink-2"}`}>
            <span aria-hidden className="size-5 shrink-0 rounded-full border border-line-strong" style={{ background: s.hex }} />
            {s.name}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The Holy Drip style guide, personalised: colours for the skin undertone, fit advice for the measured build, the
 * account's ten rules, outfit formulas and pairing cheats. "Use for my stylist" rewrites the taste profile from it,
 * so Today's looks and Shop picks follow the same rules.
 */
export function StyleGuide({ look, onTaste }: { look: AppearanceState; onTaste: (p: ClientProfile) => void }) {
  const g = useMemo(() => styleGuide({ skinTone: look.skinTone, measurements: look.measurements, bodyFrame: look.bodyFrame }), [look.skinTone, look.measurements, look.bodyFrame]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="space-y-10">
      <p className="text-small text-ink-2">
        From{" "}
        <a href={HOLYDRIP_SOURCE.url} target="_blank" rel="noopener noreferrer nofollow" className="text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink">
          {HOLYDRIP_SOURCE.handle}
        </a>
        . {HOLYDRIP_SOURCE.note}
      </p>

      <section aria-labelledby="sg-colours" className="space-y-4">
        <h3 id="sg-colours" className="display text-subheading text-ink">
          Your colours <span className="text-ink-3">· {g.undertone ? g.palette.label.toLowerCase() : "set your skin tone under Appearance"}</span>
        </h3>
        <div className="grid gap-5 sm:grid-cols-3">
          <Swatches label="Everyday neutrals" items={g.palette.neutrals} />
          <Swatches label="One accent (10–20%)" items={g.palette.accents} />
          <Swatches label="Avoid near your face" items={g.palette.avoid} muted />
        </div>
        <p className="max-w-[70ch] text-small text-ink-2">{g.palette.note}</p>
      </section>

      <section aria-labelledby="sg-fit" className="space-y-4">
        <h3 id="sg-fit" className="display text-subheading text-ink">For your build</h3>
        <ul className="grid gap-3 sm:grid-cols-2">
          {g.tips.map((t) => (
            <li key={t.title} className="rounded-[10px] border border-line p-4">
              <p className="text-ink">{t.title}</p>
              <p className="mt-1 text-small text-ink-2">{t.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="sg-pants" className="space-y-4">
        <h3 id="sg-pants" className="display text-subheading text-ink">
          Build your wardrobe from the bottom up <span className="text-ink-3">· pants</span>
        </h3>
        <ul className="grid gap-3 sm:grid-cols-2">
          {g.pants.map((p) => (
            <li key={p.kind} className="rounded-[10px] border border-line p-4">
              <p className="text-ink">{p.kind}</p>
              <p className="mt-1 text-small text-ink-2">{p.role}</p>
              <p className="mt-2 text-small text-ink-3">{p.colours.join(" · ")}</p>
            </li>
          ))}
        </ul>
        <p className="text-small text-ink-3">
          From{" "}
          <a href={PANT_SOURCE.url} target="_blank" rel="noopener noreferrer nofollow" className="underline decoration-line-strong underline-offset-4 hover:decoration-ink">
            {PANT_SOURCE.handle}
          </a>
          , paraphrased.
        </p>
      </section>

      <details className="group border-t border-line pt-5">
        <summary className="display flex min-h-11 cursor-pointer list-none items-center justify-between text-subheading text-ink">
          The ten rules <span aria-hidden className="text-ink-3 transition-transform group-open:rotate-45">+</span>
        </summary>
        <ol className="mt-3 space-y-3">
          {g.rules.map((r, i) => (
            <li key={r.title} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-2">
              <span className="mono text-ink-3">{String(i + 1).padStart(2, "0")}</span>
              <span>
                <span className="text-ink">{r.title}.</span> <span className="text-small text-ink-2">{r.body}</span>
              </span>
            </li>
          ))}
        </ol>
      </details>

      <details className="group border-t border-line pt-5">
        <summary className="display flex min-h-11 cursor-pointer list-none items-center justify-between text-subheading text-ink">
          Outfit formulas <span aria-hidden className="text-ink-3 transition-transform group-open:rotate-45">+</span>
        </summary>
        <dl className="mt-3 divide-y divide-line">
          {g.formulas.map((f) => (
            <div key={f.occasion} className="grid gap-1 py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
              <dt className="hud pt-0.5">{f.occasion}</dt>
              <dd className="m-0 text-small text-ink-2">{f.outfit}</dd>
            </div>
          ))}
        </dl>
      </details>

      <details className="group border-t border-line pt-5">
        <summary className="display flex min-h-11 cursor-pointer list-none items-center justify-between text-subheading text-ink">
          Pairing cheats <span aria-hidden className="text-ink-3 transition-transform group-open:rotate-45">+</span>
        </summary>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-small text-ink-2">
          {g.pairings.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </details>

      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-6">
        <Button
          size="sm"
          loading={busy}
          onClick={async () => {
            if (!confirm("Rewrite your taste profile from this style guide? Your stylist and Shop picks will follow these rules. Your quiz likes are kept.")) return;
            setBusy(true);
            setError(null);
            try {
              onTaste(await patchProfile({ applyStyleGuide: true }));
              setDone(true);
            } catch (e) {
              setError((e as Error).message || "That didn't save. Try again.");
            } finally {
              setBusy(false);
            }
          }}
        >
          Use for my stylist
        </Button>
        <p className="text-small text-ink-2" aria-live="polite">
          {done ? "Done. Your taste profile now follows these rules." : "Today's looks and Shop picks will follow these rules."}
        </p>
        {error && (
          <p role="alert" className="basis-full text-small text-danger">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
