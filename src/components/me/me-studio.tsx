"use client";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { PortraitViewer } from "@/components/portrait/portrait-viewer";
import { MirrorCheck } from "@/components/mirror/mirror-check";
import { HudLabel, Stage } from "@/components/studio";
import { InvitesPanel } from "./invites-panel";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { MeasurementFields, useUnits } from "./measurement-fields";
import { AppearancePickers } from "./appearance-pickers";
import { PhotoUploader } from "./photo-uploader";
import { PrivacyNote } from "./privacy-note";
import { SettingsPanel } from "./settings-panel";
import { Block } from "./block";
import { StyleGuide } from "./style-guide";
import { SaveIndicator, useAutosave } from "./use-autosave";
import { patchProfile } from "./api";
import { MEASURE_FIELDS, heightFeetInches, toDisplay, unitLabel } from "./measurements";
import type { AppearanceState, ClientProfile, PasskeyInfo } from "./types";
import type { Measurements } from "@/lib/db/schema";

/**
 * The model card stats along the bottom of the stage: height and the main measurements (in the chosen units) and
 * how many photos of you there are. HUD labels over mono figures, like the stats line of a comp card.
 */
function ModelMeta({ m, photos }: { m: Measurements; photos: number }) {
  const [units] = useUnits();
  const stats: { label: string; value: string }[] = [];
  for (const key of ["heightCm", "chestCm", "waistCm", "hipsCm"] as const) {
    const f = MEASURE_FIELDS.find((x) => x.key === key)!;
    const v = m[key];
    let shown = "not set";
    if (v != null) {
      if (key === "heightCm" && units === "imperial") {
        const h = heightFeetInches(v);
        shown = `${h.ft}′${h.inch}″`;
      } else shown = `${toDisplay(f, v, units)} ${unitLabel(f, units)}`;
    }
    stats.push({ label: f.label.split(" ")[0], value: shown });
  }
  stats.push({ label: "Photos", value: String(photos).padStart(2, "0") });
  return (
    <dl
      className="grid grid-cols-3 gap-x-4 gap-y-3 border-t border-line-strong pt-4 sm:grid-cols-5 lg:grid-cols-1 lg:gap-y-4 lg:border-t-0 lg:pt-0"
      aria-label="Your measurements"
    >
      {stats.map((s) => (
        <div key={s.label} className="min-w-0">
          <dt className="hud">{s.label}</dt>
          <dd className="mono m-0 mt-1 truncate text-[15px] text-ink">{s.value}</dd>
        </div>
      ))}
    </dl>
  );
}

type TabId = "portrait" | "photos" | "style" | "mirror" | "settings" | "friends";
const TABS: { id: TabId; label: string }[] = [
  { id: "portrait", label: "Portrait" },
  { id: "photos", label: "Photos" },
  { id: "style", label: "Style" },
  { id: "mirror", label: "Mirror check" },
  { id: "settings", label: "Settings" },
];
/** Only the owner sees this tab. */
const OWNER_TABS: { id: TabId; label: string }[] = [{ id: "friends", label: "Friends" }];
/** Hashes that open a tab; the old section anchors (#photos-h, #taste-h) still work. */
const HASH_TAB: Record<string, TabId> = { portrait: "portrait", photos: "photos", "photos-h": "photos", style: "style", "taste-h": "style", mirror: "mirror", settings: "settings", friends: "friends", invite: "friends" };

function useHashTab(): [TabId, (t: TabId) => void] {
  const [tab, setTab] = useState<TabId>("portrait");
  useEffect(() => {
    const read = () => setTab(HASH_TAB[window.location.hash.slice(1)] ?? "portrait");
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const go = (t: TabId) => {
    setTab(t);
    window.history.replaceState(null, "", t === "portrait" ? window.location.pathname : `#${t}`);
  };
  return [tab, go];
}

function TabPanel({ id, active, children }: { id: TabId; active: boolean; children: ReactNode }) {
  if (!active) return null;
  return (
    <div role="tabpanel" id={`me-panel-${id}`} aria-labelledby={`me-tab-${id}`} className="pt-8 md:pt-10">
      {children}
    </div>
  );
}

/**
 * Me: the model card, in tabs so it's never one long scroll. Portrait: your portrait on the studio stage with the
 * measurements and appearance you edit. Photos: photos of you and the guided capture. Style: the taste profile and the
 * Holy Drip style guide. Mirror check. Settings. Each tab has a hash (#photos, #style, …). Every field autosaves.
 */
export function MeStudio({
  profile: initial,
  displayName,
  passkeys,
  hasPassword,
  isOwner = false,
}: {
  profile: ClientProfile;
  displayName: string;
  passkeys: PasskeyInfo[];
  hasPassword: boolean;
  /** The first account: can invite friends. */
  isOwner?: boolean;
}) {
  const [profile, setProfile] = useState(initial);
  const [look, setLook] = useState<AppearanceState>({
    bodyFrame: initial.bodyFrame,
    measurements: initial.measurements,
    skinTone: initial.skinTone,
    hairColor: initial.hairColor,
    hairStyle: initial.hairStyle,
  });
  const saveState = useAutosave(look, (v) => patchProfile(v));
  const [taste, setTaste] = useState(initial.tasteProfile);
  const [tab, setTab] = useHashTab();
  const photoCount = Object.values(profile.bodyPhotos).filter(Boolean).length + profile.facePhotos.length;

  return (
    <main className="mx-auto max-w-[1440px] px-4 pt-6 pb-16 md:px-10 md:pt-10">
      <header className="mb-6 flex items-end justify-between gap-4 md:mb-8">
        <div className="min-w-0">
          <HudLabel>Profile</HudLabel>
          <h1 className="display mt-2 truncate text-hero text-ink">{displayName.split(" ")[0] || "Me"}</h1>
        </div>
        <SaveIndicator state={saveState} />
      </header>

      <div role="tablist" aria-label="Profile sections" className="sticky top-0 z-20 -mx-4 flex gap-1 overflow-x-auto border-b border-line bg-canvas/95 pt-[env(safe-area-inset-top)] md:top-[var(--top-h,4rem)] md:pt-0 px-4 backdrop-blur-sm no-scrollbar md:-mx-10 md:px-10">
        {(isOwner ? [...TABS, ...OWNER_TABS] : TABS).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`me-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`me-panel-${t.id}`}
            onClick={() => setTab(t.id)}
            className={cn(
              "-mb-px min-h-11 shrink-0 border-b-2 px-3 text-small whitespace-nowrap transition-colors duration-150",
              tab === t.id ? "border-ink text-ink" : "border-transparent text-ink-2 hover:text-ink",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <TabPanel id="portrait" active={tab === "portrait"}>
        <section
          className="grid gap-10 md:grid-cols-[minmax(0,6fr)_minmax(0,6fr)] md:gap-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]"
          aria-label="Avatar studio"
        >
          <Stage
            className="px-4 pt-16 pb-6 md:sticky md:top-[calc(var(--top-h,4rem)+1rem)] md:self-start md:px-8 md:pt-16 md:pb-8"
            label={<HudLabel tone="ink">Portrait</HudLabel>}
          >
            <div className="lg:grid lg:grid-cols-[7.5rem_minmax(0,1fr)] lg:items-start lg:gap-6">
              <PortraitViewer
                itemIds={null}
                caption="Your portrait"
                regenerate
                bestShape
                hairStyles
                addPhotos="here"
                photosKey={JSON.stringify([profile.bodyPhotos, profile.facePhotos])}
                onPhotosChanged={(p) => p && setProfile(p)}
                archClassName="mx-auto w-[min(64vw,280px)] md:w-[min(100%,400px,calc((100dvh-26rem)*0.75))]"
              />
              <div className="mt-6 lg:order-first lg:mt-0 lg:pt-2">
                <ModelMeta m={look.measurements} photos={photoCount} />
              </div>
            </div>
          </Stage>

          <div className="space-y-12">
            <section aria-labelledby="measure-h">
              <h2 id="measure-h" className="display mb-5 text-heading text-ink">
                Measurements
              </h2>
              <MeasurementFields value={look.measurements} onChange={(measurements) => setLook((l) => ({ ...l, measurements }))} />
            </section>
            <section aria-labelledby="appearance-h" className="border-t border-line pt-8">
              <h2 id="appearance-h" className="display mb-5 text-heading text-ink">
                Appearance
              </h2>
              <AppearancePickers value={look} onChange={setLook} />
            </section>
          </div>
        </section>
      </TabPanel>

      <TabPanel id="photos" active={tab === "photos"}>
        <Block
          id="photos-h"
          title="Photos of you"
          lead="Your portrait, try-ons and mirror checks use these. A clear full-length front photo is enough to start. Side, back and face photos make the portrait more like you."
        >
          <div className="space-y-8">
            <PhotoUploader profile={profile} onProfile={setProfile} />
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4 border-y border-line py-5" data-testid="capture-link">
              <div className="min-w-0 flex-1 basis-64">
                <p className="display text-subheading text-ink">Capture all angles</p>
                <p className="mt-1 text-small text-ink-2">
                  A guided head turn and a slow body turn with your phone, so the portrait has a real photo of your profile, ears and back. Tracking runs on
                  this device.
                </p>
              </div>
              <Button href="/me/capture?from=me" variant="secondary" size="sm">
                Start capture
              </Button>
            </div>
            <PrivacyNote />
          </div>
        </Block>
      </TabPanel>

      <TabPanel id="style" active={tab === "style"}>
        <div className="space-y-16">
          <Block id="taste-h" title="Taste profile" lead="Written by your stylist from the style quiz and your reactions to looks. You can't edit it directly.">
            {taste ? (
              <blockquote className="max-w-3xl border-l-2 border-ink pl-5 text-[1.375rem] leading-snug text-ink md:text-[1.625rem]">{taste}</blockquote>
            ) : (
              <p className="text-ink-2">No taste profile yet. Take the style quiz, or react to a few looks on Today.</p>
            )}
            <div className="mt-6 flex flex-wrap gap-3">
              <Button href="/onboarding?step=4" variant="secondary" size="sm">
                {profile.styleQuiz.length ? "Retake the style quiz" : "Take the style quiz"}
              </Button>
              {taste && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={async () => {
                    if (!confirm("Reset your taste profile? Your stylist will start learning from scratch.")) return;
                    const p = await patchProfile({ resetTaste: true });
                    setTaste(p.tasteProfile);
                    setProfile(p);
                  }}
                >
                  Reset taste profile
                </Button>
              )}
            </div>
          </Block>
          <Block id="style-guide-h" title="Style guide" lead="The rules @holydrip.club keeps repeating, applied to your skin tone and measurements.">
            <StyleGuide look={look} onTaste={(p) => { setTaste(p.tasteProfile); setProfile(p); }} />
          </Block>
        </div>
      </TabPanel>

      <TabPanel id="mirror" active={tab === "mirror"}>
        <MirrorCheck />
      </TabPanel>

      <TabPanel id="settings" active={tab === "settings"}>
        <SettingsPanel initial={initial.settings} passkeys={passkeys} hasPassword={hasPassword} />
      <p className="mt-16 border-t border-line pt-6">
        <Link
          href="/onboarding?step=1"
          className="inline-flex min-h-11 items-center text-small text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink"
        >
          Replay the welcome
        </Link>
      </p>
      </TabPanel>
      {isOwner && (
        <TabPanel id="friends" active={tab === "friends"}>
          <InvitesPanel />
        </TabPanel>
      )}
    </main>
  );
}
