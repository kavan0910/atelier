"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PortraitViewer } from "@/components/portrait/portrait-viewer";
import { HudLabel, ProgressStrip, Stage } from "@/components/studio";
import { ChevronIcon } from "@/components/room/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { MeasurementFields } from "@/components/me/measurement-fields";
import { AppearancePickers } from "@/components/me/appearance-pickers";
import { PhotoUploader } from "@/components/me/photo-uploader";
import { PrivacyNote } from "@/components/me/privacy-note";
import { SaveIndicator, useAutosave } from "@/components/me/use-autosave";
import { patchProfile } from "@/components/me/api";
import type { MeasureKey } from "@/components/me/measurements";
import type { AppearanceState, ClientProfile } from "@/components/me/types";
import { Intro } from "./intro";
import { MeasureGuide } from "./measure-guide";
import { StyleQuiz } from "./style-quiz";

const STEPS = ["Welcome", "Measurements", "Photos and appearance", "Style quiz", "Add your clothes", "Your first looks"] as const;
const BULK_ADD_HREF = `/add?mode=bulk&next=${encodeURIComponent("/onboarding?step=6")}`;

const textBtn =
  "inline-flex min-h-11 items-center gap-1 rounded-control px-3 text-small text-ink-2 transition-[color,background-color] duration-[var(--dur-quick)] ease-[var(--ease)] hover:bg-surface-2 hover:text-ink";

/** Two-digit step number, the studio's sequence voice. */
const nn = (n: number) => String(n).padStart(2, "0");

export function OnboardingFlow({ initialStep, profile: initial, name }: { initialStep: number; profile: ClientProfile; name: string }) {
  const router = useRouter();
  const [step, setStep] = useState(initialStep);
  const [profile, setProfile] = useState(initial);
  const [look, setLook] = useState<AppearanceState>({
    bodyFrame: initial.bodyFrame,
    measurements: initial.measurements,
    skinTone: initial.skinTone,
    hairColor: initial.hairColor,
    hairStyle: initial.hairStyle,
  });
  const [activeField, setActiveField] = useState<MeasureKey>("heightCm");
  const saveState = useAutosave(look, (v) => patchProfile(v));

  /** Move to step `n`, persisting that every step before it is complete (or skipped). */
  const go = useCallback((n: number) => {
    const next = Math.max(1, Math.min(6, n));
    setStep(next);
    window.history.replaceState(null, "", `/onboarding?step=${next}`);
    window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    void patchProfile({ onboardingStep: next - 1 }).catch(() => {});
  }, []);

  // Reaching the last step marks onboarding done (so returning from /add never loops back).
  useEffect(() => {
    if (step === 6) void patchProfile({ onboardingStep: 6 }).catch(() => {});
  }, [step]);

  if (step === 1) return <Intro name={name} hasPhoto={Boolean(profile.bodyPhotos.front)} onBegin={() => go(2)} />;

  /**
   * Your portrait on the stage. Before photos: the line-drawn stand-in. After a front photo is added: the base
   * portrait (you in plain clothes) renders and is revealed.
   */
  const mirror = (caption: string, className: string, addPhotos: "link" | "none") => (
    <PortraitViewer
      itemIds={null}
      caption={caption}
      addPhotos={addPhotos}
      photosKey={JSON.stringify([profile.bodyPhotos, profile.facePhotos])}
      archClassName={cn("mx-auto", className)}
    />
  );

  return (
    <div className="min-h-dvh bg-canvas">
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/90 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-3 px-2 md:gap-8 md:px-10">
          <button type="button" onClick={() => go(step - 1)} className={textBtn} aria-label="Previous step">
            <ChevronIcon dir="left" size={18} />
            <span aria-hidden>Back</span>
          </button>
          <div className="mx-auto flex w-full max-w-md flex-1 px-1 [&_li>div]:pt-1">
            <ProgressStrip count={STEPS.length} index={step - 1} label="Progress" />
          </div>
          {step < 6 ? (
            <button type="button" onClick={() => go(step + 1)} className={textBtn}>
              Skip
            </button>
          ) : (
            <span className="w-[4.25rem]" aria-hidden />
          )}
        </div>
      </header>

      {/* overflow-x-clip: a swiped quiz card flies off-screen; it must not widen the page (mobile zooms out). */}
      <main className="mx-auto max-w-[1440px] overflow-x-clip px-4 pt-6 pb-24 md:px-10 md:pt-12">
        <div className={cn("flex items-end justify-between gap-4 md:mb-10", step === 4 ? "mb-5" : "mb-8")}>
          <div>
            <p className="mono text-[13px] text-ink-3">
              <span className="text-ink">{nn(step)}</span> / {nn(STEPS.length)}
            </p>
            <h1 className="display mt-2 text-title text-ink">{STEPS[step - 1]}</h1>
          </div>
          {(step === 2 || step === 3) && <SaveIndicator state={saveState} />}
        </div>

        {step === 2 && (
          <div className="grid gap-8 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-14">
            <div className="order-2 space-y-8 md:order-1 md:sticky md:top-24 md:self-start">
              <MeasureGuide active={activeField} />
            </div>
            <div className="order-1 md:order-2">
              <p className="mb-6 max-w-lg text-ink-2">Ten measurements help the stylist and keep your portrait&rsquo;s proportions right. You need a soft tape. You can skip this and add them later in Me.</p>
              <MeasurementFields value={look.measurements} onChange={(measurements) => setLook((l) => ({ ...l, measurements }))} onFocusField={setActiveField} activeField={activeField} />
              <Button size="lg" className="mt-8" block onClick={() => go(3)}>
                Continue
              </Button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="grid gap-10 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-14">
            <Stage className="px-4 pt-16 pb-6 md:sticky md:top-24 md:self-start" label={<HudLabel tone="ink">Portrait</HudLabel>}>
              {mirror("Your portrait", "w-[min(60vw,240px)] md:w-full md:max-w-[320px]", "none")}
            </Stage>
            <div className="space-y-12">
              <AppearancePickers value={look} onChange={setLook} />
              <div className="space-y-5">
                <PhotoUploader profile={profile} onProfile={setProfile} />
                <p className="text-small text-ink-2" data-testid="capture-link">
                  Optional: <a href="/me/capture?from=onboarding" className="text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink">capture all angles</a> with a guided head and body turn, so your sides and back look like you.
                </p>
                <PrivacyNote />
              </div>
              <Button size="lg" block onClick={() => go(4)}>
                Continue
              </Button>
            </div>
          </div>
        )}

        {step === 4 && (
          <>
            <p className="mx-auto mb-6 max-w-sm text-center text-small text-ink-2 md:mb-10 md:text-body">
              16 looks, about 2 minutes. Swipe right on what you would wear and left on what you would not.
            </p>
            <StyleQuiz onDone={() => go(5)} />
          </>
        )}

        {step === 5 && (
          <div className="grid gap-12 md:grid-cols-2 md:items-start md:gap-16">
            <div>
              <p className="max-w-md text-ink-2">
                Photograph 20 or more pieces you wear often, such as shirts, knits, trousers, coats and shoes. Backgrounds are removed on this device, then Atelier
                tags each piece for you to confirm.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Button href={BULK_ADD_HREF} size="lg">
                  Start bulk add
                </Button>
                <Button variant="ghost" size="lg" onClick={() => go(6)}>
                  Later
                </Button>
              </div>
            </div>
            <ol className="border-t border-line">
              {["Lay each piece flat or hang it against a plain wall.", "Select a batch of photos at once.", "Swipe to confirm the tags."].map((t, i) => (
                <li key={t} className="flex items-baseline gap-5 border-b border-line py-5">
                  <span className="mono shrink-0 text-[13px] text-ink-3">{nn(i + 1)}</span>
                  <span className="text-subheading text-ink">{t}</span>
                </li>
              ))}
            </ol>
          </div>
        )}

        {step === 6 && (
          <div className="grid gap-10 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:items-center md:gap-16">
            <Stage className="px-4 pt-16 pb-6" label={<HudLabel tone="ink">Portrait</HudLabel>}>
              {mirror("Your portrait", "w-[min(60vw,240px)] md:w-full md:max-w-[320px]", "link")}
            </Stage>
            <div>
              <p className="max-w-md text-[1.0625rem] text-ink-2">
                Each morning Today shows three looks: <strong className="font-semibold text-ink">Safe</strong>,{" "}
                <strong className="font-semibold text-ink">Elevated</strong> and <strong className="font-semibold text-ink">Wildcard</strong>. They are chosen for the
                weather, your plans and what is clean.
              </p>
              <Button size="lg" className="mt-8" onClick={() => router.push("/today")}>
                See today&rsquo;s looks
              </Button>
              <p className="mt-4 text-small text-ink-3">You can change any of this later in Me.</p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
