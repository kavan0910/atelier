"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ClothingRail } from "@/components/three/clothing-rail";
import type { RailItem } from "@/components/three/types";
import { PortraitStage, type PortraitStageProps } from "@/components/portrait/portrait-stage";
import type { Frames } from "@/components/portrait/api";
import { Plaque } from "@/components/room/plaque";
import { Spotlight, type SpotlightLight } from "@/components/room/spotlight";
import { Button, Chip, Sheet } from "@/components/ui";
import { ANGLES, ANGLE_LABEL, type Angle } from "@/lib/portrait/angles";

/** Procedurally drawn demo frames (scripts/demo-portrait-frames.mjs). Never real people. */
const FIXTURE = Object.fromEntries(ANGLES.map((a) => [a, `/demo/portrait/${a}.svg`])) as Frames;
const only = (keep: Angle[]): Frames => Object.fromEntries(ANGLES.map((a) => [a, keep.includes(a) ? FIXTURE[a] : null])) as Frames;

const STATES = ["Turn", "Turn to render", "First render", "No photo", "No Gemini key", "Daily cap", "Error"] as const;
type LabState = (typeof STATES)[number];

const LIGHTS: SpotlightLight[] = ["warm", "day", "rain", "snow", "evening"];

const RAIL: RailItem[] = [
  ["navy-blazer", "Navy blazer", "#1f2a44"],
  ["blue-stripe-shirt", "Blue stripe shirt", "#e3ebf5"],
  ["beige-chinos", "Beige chinos", "#c9b48f"],
  ["indigo-jeans", "Indigo jeans", "#2f3f66"],
  ["white-sneakers", "White sneakers", "#f4efe6"],
  ["tan-loafers", "Tan loafers", "#8a5a33"],
  ["camel-blazer", "Camel blazer", "#b08d57"],
  ["black-dress", "Black dress", "#121110"],
].map(([id, name, hex], i) => ({ id, name, imageUrl: `/demo/wardrobe/${id}.svg`, colors: [{ name, hex }], laundry: i === 3 ? "laundry" : "clean" }));

/**
 * Portrait lab: every state of the photo-real portrait viewer, driven by demo frames instead of Gemini, so the
 * drag, crossfade, spring snap, curtain reveal and fallbacks can be checked without a key. Plus the clothing rail.
 */
export function StageLab() {
  const [state, setState] = useState<LabState>("Turn");
  const [light, setLight] = useState<SpotlightLight>("warm");
  const [frames, setFrames] = useState<Frames>(FIXTURE);
  const [pending, setPending] = useState<Angle[]>([]);
  const [curtain, setCurtain] = useState(false);
  const [rest, setRest] = useState<Angle>("front");
  const [picked, setPicked] = useState<string | null>(null);
  const timers = useRef<number[]>([]);

  const later = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms));
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const pick = (s: LabState) => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setState(s);
    setPending([]);
    setCurtain(false);
    if (s === "Turn") setFrames(FIXTURE);
    else if (s === "Turn to render") setFrames(only(["front", "three-quarter-left", "three-quarter-right"]));
    else if (s === "Daily cap") setFrames(only(["front", "three-quarter-left"]));
    else if (s === "First render") {
      setFrames(only([]));
      setCurtain(true);
      setPending(["front"]);
      later(2600, () => {
        setFrames(only(["front"]));
        setPending(["three-quarter-left", "three-quarter-right"]);
        setCurtain(false);
        later(1800, () => {
          setFrames(only(["front", "three-quarter-left", "three-quarter-right"]));
          setPending([]);
        });
      });
    }
  };

  // "Turn to render": resting on a missing angle renders it (simulated 2.2 s).
  const onRest = useCallback(
    (a: Angle) => {
      setRest(a);
      if (state !== "Turn to render" || frames[a]) return;
      setPending((p) => (p.includes(a) ? p : [...p, a]));
      timers.current.push(
        window.setTimeout(() => {
          setFrames((f) => ({ ...f, [a]: FIXTURE[a] }));
          setPending((p) => p.filter((x) => x !== a));
        }, 2200),
      );
    },
    [state, frames],
  );

  const arch = "w-[min(100%,calc(64dvh*0.75),27rem)] aspect-[3/4]";
  let props: PortraitStageProps;
  const turntable = { kind: "turntable" as const, frames, pending, onRest, resetKey: state, label: "Demo mannequin, look 1, Safe" };
  switch (state) {
    case "No photo":
      props = { content: { kind: "figure" }, note: "Add a full-length front photo to see yourself here.", actions: <Button href="/me" variant="secondary" size="sm">Add photos on Me</Button> };
      break;
    case "No Gemini key":
      props = { content: { kind: "photo", src: FIXTURE.front!, alt: "Your front photo" }, caption: "Look 1, Safe.", note: "This is your photo. A Gemini key turns it into a portrait you can turn around." };
      break;
    case "Daily cap":
      props = { content: turntable, caption: "Look 1, Safe. Drag to turn.", note: "Today's 40 renders are used, so only the angles already made can turn. More tomorrow." };
      break;
    case "Error":
      props = { content: { kind: "photo", src: FIXTURE.front!, alt: "Your front photo" }, error: { message: "Gemini couldn't render this portrait. Try again, or try a clearer front photo.", onRetry: () => pick("First render") } };
      break;
    case "First render":
      props = {
        content: frames.front ? turntable : { kind: "blank" },
        curtainClosed: curtain,
        status: curtain ? "Dressing you in this look. Usually 10 to 40 seconds." : null,
        caption: "Look 1, Safe. Drag to turn.",
      };
      break;
    default:
      props = { content: turntable, caption: "Look 1, Safe. Drag to turn." };
  }

  return (
    <main className="min-h-dvh bg-room pb-24 text-ivory">
      <header className="px-4 pt-8 md:px-12 md:pt-12">
        <Plaque>Dev</Plaque>
        <h1 className="display mt-3 text-title">Portrait lab</h1>
        <p className="mt-2 max-w-[60ch] text-small text-ivory-2">
          The photo-real portrait viewer with demo frames (a drawn mannequin, not a person). Drag the mirror, flick it, or use the arrows and the
          left and right keys. Pinch, double tap or press + and − to zoom; zoomed in, drag to look around. The corner button opens
          fitting mode.
        </p>
      </header>

      <section className="mt-8 grid gap-8 px-4 md:grid-cols-[minmax(0,1fr)_360px] md:px-12">
        <Spotlight light={light} strength={1.25} className="flex flex-col items-center pt-6 pb-6">
          <PortraitStage {...props} archClassName={arch} ratio={null} className="w-full" />
        </Spotlight>

        <div className="space-y-8">
          <div>
            <h2 className="plaque-text mb-3">State</h2>
            <div role="group" aria-label="State" className="flex flex-wrap gap-2">
              {STATES.map((s) => (
                <Chip key={s} selected={state === s} onClick={() => pick(s)}>
                  {s}
                </Chip>
              ))}
            </div>
          </div>
          <div>
            <h2 className="plaque-text mb-3">Light</h2>
            <div role="group" aria-label="Light" className="flex flex-wrap gap-2">
              {LIGHTS.map((l) => (
                <Chip key={l} selected={light === l} onClick={() => setLight(l)}>
                  {l}
                </Chip>
              ))}
            </div>
          </div>
          <dl className="space-y-2 text-small">
            <div className="flex justify-between gap-4 border-b border-seam pb-2">
              <dt className="text-ivory-3">Resting on</dt>
              <dd data-testid="lab-rest">{ANGLE_LABEL[rest]}</dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-seam pb-2">
              <dt className="text-ivory-3">Rendered</dt>
              <dd>{ANGLES.filter((a) => frames[a]).length} of 6</dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-seam pb-2">
              <dt className="text-ivory-3">Rendering</dt>
              <dd>{pending.length ? pending.map((a) => ANGLE_LABEL[a]).join(", ") : "Nothing"}</dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="mt-16 px-4 md:px-12">
        <h2 className="display text-heading">Clothing rail</h2>
        <ClothingRail items={RAIL} onSelect={setPicked} className="mt-6 h-[440px] rounded-panel" />
      </section>

      <Sheet open={picked !== null} onClose={() => setPicked(null)} title={RAIL.find((r) => r.id === picked)?.name} description="Picked from the rail">
        <p className="text-ivory-2">Picked from the rail.</p>
      </Sheet>
    </main>
  );
}
