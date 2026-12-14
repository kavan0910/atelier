"use client";
/* eslint-disable @next/next/no-img-element -- local blob previews and private, auth-gated files */
/**
 * Capture all angles: a Face ID style guided capture that gives the portrait a real photo for each angle.
 * Intro → Face (head turn) → Body turn (360° in place) → Review (retake any angle) → Save → Keep new / Go back.
 * Capturing happens entirely on the device; Save uploads only the frames shown on the review screen, to this
 * Atelier server.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { targetLabel, type CaptureKind } from "@/lib/portrait/captures";
import { CropCorners, HudLabel } from "@/components/studio";
import { CheckIcon } from "@/components/room/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Spinner } from "@/components/ui/spinner";
import { captureForm, decideCaptures, fetchCaptures, saveCaptures, type CaptureSetDTO, type CapturesDTO } from "./api";
import { CaptureStep } from "./capture-step";
import { createTracker, filledCount, type Tracker } from "./sectors";

type Phase =
  | { kind: "loading" }
  | { kind: "intro" }
  | { kind: "body-intro" }
  | { kind: "step"; step: CaptureKind; focus: number | null; then: "review" | "body-intro" }
  | { kind: "review" }
  | { kind: "saving" }
  | { kind: "decide"; data: CapturesDTO; justSaved: boolean }
  | { kind: "saved"; count: number };

export function CaptureFlow({ backHref, backLabel }: { backHref: string; backLabel: string }) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [existing, setExisting] = useState<CaptureSetDTO | null>(null);
  const [face, setFace] = useState<Tracker>(() => createTracker("face"));
  const [body, setBody] = useState<Tracker>(() => createTracker("body"));
  const [frames] = useState(() => new Map<string, Blob>());
  const [error, setError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchCaptures(ctrl.signal)
      .then((d) => {
        setExisting(d.current);
        setPhase(d.previous ? { kind: "decide", data: d, justSaved: false } : { kind: "intro" });
      })
      .catch(() => !ctrl.signal.aborted && setPhase({ kind: "intro" }));
    return () => ctrl.abort();
  }, []);

  const stepDone = useCallback(
    (kind: CaptureKind, then: "review" | "body-intro") => (t: Tracker) => {
      if (kind === "face") setFace(t);
      else setBody(t);
      setPhase({ kind: then });
    },
    [],
  );

  const save = async () => {
    setError(null);
    const { form, count } = captureForm([face, body], frames);
    if (!count) return setError("Capture at least one angle first.");
    setPhase({ kind: "saving" });
    try {
      const d = await saveCaptures(form);
      setExisting(d.current);
      frames.clear();
      setPhase(d.previous ? { kind: "decide", data: d, justSaved: true } : { kind: "saved", count });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Your photos couldn't be saved.");
      setPhase({ kind: "review" });
    }
  };

  const decide = async (action: "commit" | "revert") => {
    setDeciding(true);
    setError(null);
    try {
      const d = await decideCaptures(action);
      setExisting(d.current);
      setPhase(action === "commit" ? { kind: "saved", count: d.current?.frames.length ?? 0 } : { kind: "intro" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setDeciding(false);
    }
  };

  if (phase.kind === "step") {
    return (
      <CaptureStep
        key={`${phase.step}:${phase.focus}`}
        kind={phase.step}
        initial={phase.step === "face" ? face : body}
        frames={frames}
        focus={phase.focus}
        onDone={stepDone(phase.step, phase.then)}
        onBack={() => setPhase(phase.focus !== null || phase.then === "review" ? { kind: "review" } : { kind: phase.step === "face" ? "intro" : "body-intro" })}
      />
    );
  }

  let body_: React.ReactNode;
  switch (phase.kind) {
    case "loading":
      body_ = (
        <p role="status" className="flex items-center gap-2.5 py-16 text-ink-2">
          <Spinner size={14} /> Loading.
        </p>
      );
      break;
    case "intro":
      body_ = (
        <Intro
          existing={existing}
          onFace={() => setPhase({ kind: "step", step: "face", focus: null, then: "body-intro" })}
          onBody={() => setPhase({ kind: "body-intro" })}
        />
      );
      break;
    case "body-intro":
      body_ = <BodyIntro faceCount={filledCount(face)} onStart={() => setPhase({ kind: "step", step: "body", focus: null, then: "review" })} onSkip={() => setPhase({ kind: "review" })} />;
      break;
    case "review":
    case "saving":
      body_ = (
        <Review
          face={face}
          body={body}
          frames={frames}
          saving={phase.kind === "saving"}
          onRetake={(step, focus) => setPhase({ kind: "step", step, focus, then: "review" })}
          onSave={save}
        />
      );
      break;
    case "decide":
      body_ = <Decide data={phase.data} justSaved={phase.justSaved} deciding={deciding} onDecide={decide} />;
      break;
    case "saved":
      body_ = (
        <div className="space-y-5 py-4" data-testid="capture-saved">
          <h2 className="display text-title text-ink">Saved {phase.count} photos</h2>
          <p className="max-w-prose text-ink-2">Your portrait uses them from now on. Each angle renders again the next time you turn to it.</p>
          <Button href={backHref}>{backLabel}</Button>
        </div>
      );
      break;
  }

  return (
    <main className="mx-auto min-h-dvh w-full max-w-5xl px-4 pt-[calc(env(safe-area-inset-top)+16px)] pb-16 md:px-10 md:pt-10" data-testid="capture-flow">
      <div className="mb-8 flex items-center justify-between gap-3">
        <Link href={backHref} className="inline-flex min-h-11 items-center rounded-control px-1 text-small text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink">
          {backLabel}
        </Link>
      </div>
      {error && (
        <p role="alert" className="mb-4 text-danger">
          {error}
        </p>
      )}
      {body_}
    </main>
  );
}

function Intro({ existing, onFace, onBody }: { existing: CaptureSetDTO | null; onFace: () => void; onBody: () => void }) {
  return (
    <div className="space-y-8">
      <header className="space-y-3">
        <HudLabel as="p">Guided capture</HudLabel>
        <h1 className="display text-hero text-ink">Capture all angles</h1>
        <p className="max-w-prose text-ink-2">
          The portrait guesses your profile, ears and the back of your head from a front photo. A short guided capture gives it a real photo from each angle.
        </p>
      </header>
      <ol className="grid border-t border-line md:grid-cols-3 md:gap-8">
        {[
          { n: 1, title: "Face", text: "Hold the phone at eye level and turn your head slowly, left and right. About 20 seconds." },
          { n: 2, title: "Body turn", text: "Prop the phone at waist height about 2.5 metres away and turn slowly once around. About a minute." },
          { n: 3, title: "Review", text: "Check each angle, retake any you don't like, then save." },
        ].map((s) => (
          <li key={s.n} className="border-b border-line py-4 md:border-b-0 md:pt-5">
            <p className="mono text-[13px] text-ink-3">
              <span className="sr-only">Step </span>
              {String(s.n).padStart(2, "0")}
            </p>
            <p className="display mt-1 text-subheading text-ink">{s.title}</p>
            <p className="mt-1.5 text-small text-ink-2">{s.text}</p>
          </li>
        ))}
      </ol>
      <p className="max-w-prose border-l-2 border-line-strong py-1 pl-4 text-small text-ink-2" data-testid="capture-privacy">
        Tracking runs on this device. Nothing leaves it while you capture. When you press Save, only the photos you keep go to your own Atelier server, and from there to the portrait renderer like your other photos.
      </p>
      {existing && (
        <p className="text-small text-ink-3">
          You have {existing.frames.length} capture photos from {new Date(existing.savedAt).toLocaleDateString(undefined, { day: "numeric", month: "long" })}. A new capture replaces the angles you retake, and you can go back afterwards.
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button size="lg" onClick={onFace} data-testid="capture-start-face">
          Start with your face
        </Button>
        <Button size="lg" variant="secondary" onClick={onBody}>
          Body turn only
        </Button>
      </div>
      <p className="text-small text-ink-3">Wear fitted clothes, tie long hair back if you can, and stand in even light against a plain wall.</p>
    </div>
  );
}

function BodyIntro({ faceCount, onStart, onSkip }: { faceCount: number; onStart: () => void; onSkip: () => void }) {
  return (
    <div className="space-y-7" data-testid="capture-body-intro">
      {faceCount > 0 && (
        <p className="inline-flex items-center gap-2 text-small text-ok">
          <CheckIcon size={16} /> Face done, {faceCount} angles
        </p>
      )}
      <h1 className="display text-title text-ink">Body turn</h1>
      <div className="grid items-center gap-8 md:grid-cols-[1fr_280px]">
        <ul className="border-t border-line text-ink-2 [&>li]:border-b [&>li]:border-line [&>li]:py-3">
          <li>Prop the phone upright at waist height, on a shelf or chair, about 2.5 metres away.</li>
          <li>Press Start, walk back to your spot and face the phone. You have 5 seconds.</li>
          <li>Turn slowly to your right, all the way round. The dial fills as you go; pause briefly when it tells you to hold still.</li>
          <li>The front camera lets you read the screen. The rear camera is sharper; it ticks the dial without you seeing it.</li>
        </ul>
        <SetupFigure />
      </div>
      <div className="flex flex-wrap gap-3">
        <Button size="lg" onClick={onStart} data-testid="capture-body-go">
          Set up the camera
        </Button>
        <Button size="lg" variant="secondary" onClick={onSkip}>
          Skip to review
        </Button>
      </div>
    </div>
  );
}

/** Side view of the setup: a phone on a stool, a dashed 2.5 m line, a standing figure. */
function SetupFigure() {
  return (
    <svg viewBox="0 0 200 140" className="studio-stage mx-auto w-full max-w-[280px] rounded-panel text-ink-3" aria-label="Phone at waist height, about 2.5 metres from you">
      <g fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M8 128h184" />
        <path d="M22 128V86M44 128V86M18 86h30" />
        <rect x="27" y="62" width="12" height="22" rx="2" className="stroke-ink" />
        <path d="M54 72h86" strokeDasharray="3 4" />
        <path d="M54 68v8M140 68v8" />
        <circle cx="168" cy="40" r="8" className="stroke-ink" />
        <path d="M168 48v40M156 62l12-6 12 6M162 128l6-40 6 40" className="stroke-ink" />
      </g>
      <text x="97" y="64" textAnchor="middle" className="fill-ink-2 font-mono text-[10px]">2.5 m</text>
    </svg>
  );
}

/** Object URLs for the kept frames, made and revoked in one effect (safe under Strict Mode's double run). */
function useBlobUrls(frames: Map<string, Blob>, ids: string[]) {
  const key = ids.join("|");
  const [urls, setUrls] = useState<Map<string, string>>(() => new Map());
  useEffect(() => {
    const m = new Map<string, string>();
    for (const id of key ? key.split("|") : []) {
      const b = frames.get(id);
      if (b) m.set(id, URL.createObjectURL(b));
    }
    /* eslint-disable-next-line react-hooks/set-state-in-effect -- URLs must be created where they are revoked */
    setUrls(m);
    return () => m.forEach((u) => URL.revokeObjectURL(u));
  }, [frames, key]);
  return urls;
}

function Review({
  face,
  body,
  frames,
  saving,
  onRetake,
  onSave,
}: {
  face: Tracker;
  body: Tracker;
  frames: Map<string, Blob>;
  saving: boolean;
  onRetake: (step: CaptureKind, target: number) => void;
  onSave: () => void;
}) {
  const ids = [...face.sectors, ...body.sectors].map((s) => s.best?.frameId).filter((x): x is string => Boolean(x));
  const urls = useBlobUrls(frames, ids);
  const count = [...face.sectors, ...body.sectors].filter((s) => s.filled && s.best && frames.has(s.best.frameId)).length;
  return (
    <div className="space-y-10" data-testid="capture-review-screen">
      <header className="space-y-2">
        <h1 className="display text-title text-ink">Review</h1>
        <p className="max-w-prose text-ink-2">Retake any angle that is blurred, cut off or badly lit. Only these photos are saved.</p>
      </header>
      {[face, body].map((t) => (
        <section key={t.kind} aria-labelledby={`review-${t.kind}`}>
          <h2 id={`review-${t.kind}`} className="mb-3 flex items-baseline justify-between gap-4 border-b border-line pb-2">
            <span className="display text-subheading text-ink">{t.kind === "face" ? "Face" : "Body turn"}</span>
            <span className="mono text-[13px] text-ink-3">
              {filledCount(t)} of {t.sectors.length}
            </span>
          </h2>
          {/* A contact sheet: frames edge to edge, frame number and angle under each, retake beside it. */}
          <ul className={cn("grid gap-x-1 gap-y-4", t.kind === "face" ? "grid-cols-4 sm:grid-cols-7" : "grid-cols-4 sm:grid-cols-8")}>
            {t.sectors.map((s) => {
              const url = s.best ? urls.get(s.best.frameId) : undefined;
              const label = targetLabel(t.kind, s.target);
              return (
                <li key={s.target} className="flex min-w-0 flex-col" data-testid={`review-${t.kind}-${s.target}`}>
                  <div className={cn("relative overflow-hidden", url ? "bg-surface-2" : "studio-stage", t.kind === "face" ? "aspect-[4/5]" : "aspect-[3/4]")}>
                    {url ? (
                      <img src={url} alt={label} className={cn("absolute inset-0 size-full", t.kind === "face" ? "object-cover" : "object-contain")} />
                    ) : (
                      <span className="hud absolute inset-0 grid place-items-center px-2 text-center">{s.optional ? "Optional" : "Not taken"}</span>
                    )}
                  </div>
                  <p className="mt-1.5 flex items-baseline gap-1.5 text-[13px] leading-snug text-ink">
                    <span aria-hidden className="mono text-[11px] text-ink-3">
                      {String(t.sectors.indexOf(s) + 1).padStart(2, "0")}
                    </span>
                    {label}
                  </p>
                  <p className="mono text-[11px] text-ink-3">{s.best ? (s.best.manual ? "Taken by hand" : `Measured ${Math.round(Math.abs(t.kind === "body" && s.best.yaw > 180 ? s.best.yaw - 360 : s.best.yaw))}°`) : " "}</p>
                  <button
                    type="button"
                    onClick={() => onRetake(t.kind, s.target)}
                    disabled={saving}
                    className="mt-auto min-h-11 self-start rounded-control px-0 text-small text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink disabled:opacity-45"
                    aria-label={`${url ? "Retake" : "Take"} ${label.toLowerCase()}`}
                  >
                    {url ? "Retake" : "Take"}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <div className="space-y-3 border-t border-line pt-6">
        <p className="text-small text-ink-2">Saving uploads these {count} photos to your Atelier server. Your portrait then renders each angle from the closest real photo.</p>
        <Button size="lg" onClick={onSave} disabled={!count || saving} loading={saving} data-testid="capture-save">
          {saving ? "Saving" : `Save ${count} photos`}
        </Button>
      </div>
    </div>
  );
}

function Decide({ data, justSaved, deciding, onDecide }: { data: CapturesDTO; justSaved: boolean; deciding: boolean; onDecide: (a: "commit" | "revert") => void }) {
  const pick = (s: CaptureSetDTO | null) => s?.frames.find((f) => f.id === "body:0") ?? s?.frames.find((f) => f.kind === "body") ?? s?.frames[0] ?? null;
  const before = pick(data.previous);
  const after = pick(data.current);
  return (
    <div className="space-y-6" data-testid="capture-decide">
      <h1 className="display text-title text-ink">{justSaved ? "Keep the new photos?" : "You haven't chosen yet"}</h1>
      <p className="max-w-prose text-ink-2">
        {justSaved ? "Your previous capture is kept until you choose." : "You saved a new capture earlier. Your previous one is kept until you choose."}
      </p>
      <div className="grid max-w-md grid-cols-2 gap-3">
        {[
          { label: `Previous, ${data.previous?.frames.length ?? 0} photos`, f: before, hi: false },
          { label: `New, ${data.current?.frames.length ?? 0} photos`, f: after, hi: true },
        ].map((x) => (
          <figure key={x.label} className="min-w-0">
            <div className={cn("relative aspect-[3/4] overflow-hidden rounded-panel", x.f ? "bg-surface-2" : "studio-stage", x.hi && "ring-2 ring-ink")}>
              {x.f ? <img src={x.f.url} alt={x.label} className="absolute inset-0 size-full object-cover" /> : <span className="hud absolute inset-0 grid place-items-center">No photo</span>}
              {x.hi && <CropCorners inset={8} size={10} />}
            </div>
            <figcaption className={cn("mono mt-2 text-[12px]", x.hi ? "text-ink" : "text-ink-2")}>{x.label}</figcaption>
          </figure>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => onDecide("commit")} disabled={deciding} data-testid="capture-keep">
          Keep new
        </Button>
        <Button variant="secondary" onClick={() => onDecide("revert")} disabled={deciding}>
          Go back to previous
        </Button>
      </div>
    </div>
  );
}
