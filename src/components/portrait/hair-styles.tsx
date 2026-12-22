"use client";
/* eslint-disable @next/next/no-img-element -- private, auth-gated photos and renders */
import { useCallback, useEffect, useRef, useState } from "react";
import { CameraIcon } from "@/components/room/icons";
import { SPRINGS, spring } from "@/components/room/spring";
import { CompareSlider } from "@/components/tryon/compare-slider";
import { CropCorners } from "@/components/studio/hud";
import { Button, buttonClass } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { cn } from "@/components/ui/cn";
import { Sheet } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { IMAGE_ACCEPT, isImageFile, toBrowserReadable } from "@/lib/heic-client";
import { HAIR_NOTE } from "@/lib/portrait/hair";
import { HAIR_ASPECT, fallbackBox, growFaceBox, zoomFrame, type Box } from "@/lib/portrait/hair-box";
import { HAIRSTYLES, hairDepartmentOf, hairStyleById, stylesFor, type HairDepartment } from "@/lib/portrait/hairstyles";
import { PortraitClientError, clearHairSource, fetchHairStatus, preloadFrames, requestHair, setHairSource, uploadHairPhoto, type HairStatusDTO } from "./api";
import { detectFaceBox, loadImage } from "./face-detect";

const BUSY_RETRY_MS = 3000;
const BUSY_RETRIES = 20;
const FRAME_RATIO = `${HAIR_ASPECT * 10} / 10`; // 4 / 5

type Phase =
  | { kind: "loading" }
  /** No photo of your face yet: add one. */
  | { kind: "pick"; status: HairStatusDTO }
  /** Zooming in on your face and hair, then cutting the crop. */
  | { kind: "framing"; status: HairStatusDTO; url: string; from: "own" | "face" | "front" | "best" }
  | { kind: "ready"; status: HairStatusDTO }
  | { kind: "error"; message: string };

export type HairStylesProps = { open: boolean; onClose: () => void; onUsage?: (u: HairStatusDTO["usage"]) => void };

/**
 * "Try a hairstyle": pick a photo of your face (a close face photo first), the sheet finds your face on the device and
 * zooms in on your face and hair, and only that crop is sent to Gemini. Tap a popular style to see you in it, as a
 * Now / style wipe in the same zoomed framing; every style you've tried stays in a grid to compare side by side. Only
 * the style you tap is rendered (one image call, cached); "Make another take" asks for a new one. Always labelled as
 * an AI illustration. Without a Gemini key, or with new renders off, the sheet says so and still frames your photo.
 */
export function HairStyles({ open, onClose, onUsage }: HairStylesProps) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const run = useRef(0);
  const ctrl = useRef<AbortController | null>(null);
  const onUsageRef = useRef(onUsage);
  useEffect(() => {
    onUsageRef.current = onUsage;
  });

  /** `fresh`: a photo was just added, so frame it even though an older crop exists. */
  const load = useCallback(async (id: number, signal?: AbortSignal, fresh = false) => {
    const s = await fetchHairStatus(signal);
    if (id !== run.current) return;
    onUsageRef.current?.(s.usage);
    if (fresh && s.candidate?.url) setPhase({ kind: "framing", status: s, url: s.candidate.url, from: s.candidate.from });
    else if (s.hasSource && s.sourceUrl) {
      await preloadFrames([s.sourceUrl, ...Object.values(s.results)]);
      if (id === run.current) setPhase({ kind: "ready", status: s });
    } else if (s.candidate?.url) setPhase({ kind: "framing", status: s, url: s.candidate.url, from: s.candidate.from });
    else setPhase({ kind: "pick", status: s });
  }, []);

  useEffect(() => {
    if (!open) return;
    const id = ++run.current;
    const c = new AbortController();
    ctrl.current?.abort();
    ctrl.current = c;
    /* eslint-disable react-hooks/set-state-in-effect -- opening resets the sheet */
    setPhase({ kind: "loading" });
    /* eslint-enable react-hooks/set-state-in-effect */
    load(id, c.signal).catch((e) => {
      if (id !== run.current || c.signal.aborted) return;
      setPhase({ kind: "error", message: e instanceof Error ? e.message : "Couldn't load this. Try again." });
    });
    return () => c.abort();
  }, [open, load]);

  const reload = useCallback((fresh = false) => {
    const id = ++run.current;
    ctrl.current?.abort();
    load(id, undefined, fresh).catch((e) => id === run.current && setPhase({ kind: "error", message: e instanceof Error ? e.message : "Couldn't load this. Try again." }));
  }, [load]);

  const close = () => {
    run.current++; // an answer that arrives after closing is ignored
    ctrl.current?.abort();
    onClose();
  };

  let body: React.ReactNode;
  switch (phase.kind) {
    case "loading":
      body = (
        <Frame>
          <div className="absolute inset-0 grid place-items-center" role="status">
            <Spinner size={20} />
          </div>
        </Frame>
      );
      break;
    case "pick":
      body = <PickPhoto onAdded={() => reload(true)} onBack={phase.status.hasSource ? () => reload() : undefined} />;
      break;
    case "framing":
      body = <FramingStep key={phase.url} url={phase.url} from={phase.from} onDone={() => reload()} onError={(message) => setPhase({ kind: "error", message })} onOther={() => setPhase({ kind: "pick", status: phase.status })} />;
      break;
    case "ready":
      body = <Ready status={phase.status} onUsage={(u) => onUsageRef.current?.(u)} onChangePhoto={() => setPhase({ kind: "pick", status: phase.status })} onDeleted={close} />;
      break;
    case "error":
      body = (
        <div role="alert" className="space-y-3">
          <p className="text-danger">{phase.message}</p>
          <Button variant="secondary" size="sm" onClick={() => reload()}>
            Try again
          </Button>
        </div>
      );
      break;
  }

  return (
    <Sheet open={open} onClose={close} title="Try a hairstyle" description="See yourself in popular styles, zoomed in on your face and hair. An illustration, not a promise.">
      <div data-testid="hair-styles" className="mx-auto w-full max-w-[26rem]">
        {body}
      </div>
    </Sheet>
  );
}

/** Add a close photo of your face (camera or file, HEIC fine). It is kept for hairstyles only, apart from your avatar's photos. */
function PickPhoto({ onAdded, onBack }: { onAdded: () => void; onBack?: () => void }) {
  const file = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setError(null);
    if (!isImageFile(f)) return setError("That file isn't an image. Choose a photo.");
    setBusy(true);
    try {
      await uploadHairPhoto(await toBrowserReadable(f));
      onAdded();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That photo couldn't be saved. Try again.");
      setBusy(false);
    }
  };
  return (
    <div data-testid="hair-pick">
      <p className="text-small text-ink-2">Add a close photo of your face with all of your hair in view: facing the camera, in good light, hair not covered by a hat.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={() => file.current?.click()} loading={busy} disabled={busy}>
          Choose a photo
        </Button>
        <Button variant="secondary" onClick={() => camera.current?.click()} disabled={busy} icon={<CameraIcon size={16} />} aria-label="Take a photo of your face with the camera">
          Camera
        </Button>
      </div>
      {onBack && (
        <Button variant="ghost" size="sm" className="mt-3" onClick={onBack} disabled={busy}>
          Back to my styles
        </Button>
      )}
      <p className="mt-4 text-small text-ink-3">Only a crop of your head and hair is sent to Gemini, and only when you try a style. This photo is kept for hairstyles only, in your private folder, apart from your avatar photos. You can delete it any time.</p>
      {error && (
        <p role="alert" className="mt-3 text-danger">
          {error}
        </p>
      )}
      <input ref={file} type="file" accept={IMAGE_ACCEPT} className="sr-only" tabIndex={-1} aria-label="Face photo file" onChange={onChange} />
      <input ref={camera} type="file" accept={IMAGE_ACCEPT} capture="user" className="sr-only" tabIndex={-1} aria-hidden onChange={onChange} />
    </div>
  );
}

/**
 * Find the face on this device, zoom from the whole photo to the face and hair, then cut the crop on the server.
 * With reduced motion the zoom is skipped. If no face is found the top of the photo is used.
 */
function FramingStep({ url, from, onDone, onError, onOther }: { url: string; from: "own" | "face" | "front" | "best"; onDone: () => void; onError: (m: string) => void; onOther: () => void }) {
  const frame = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const [step, setStep] = useState<"finding" | "zooming" | "saving">("finding");
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const doneRef = useRef(onDone);
  const errRef = useRef(onError);
  useEffect(() => {
    doneRef.current = onDone;
    errRef.current = onError;
  });

  useEffect(() => {
    let dead = false;
    let sp: ReturnType<typeof spring> | null = null;
    (async () => {
      try {
        const el = await loadImage(url);
        if (dead) return;
        const fw = frame.current?.clientWidth ?? 360;
        const fh = fw / HAIR_ASPECT;
        const natural = { w: el.naturalWidth, h: el.naturalHeight };
        setSize({ w: natural.w, h: natural.h });
        const face = await detectFaceBox(el);
        if (dead) return;
        const box: Box = face ? growFaceBox(face, natural.w, natural.h) : fallbackBox(natural.w, natural.h);
        setStep("zooming");
        const apply = (t: number) => {
          const z = zoomFrame(fw, fh, natural.w, natural.h, box, t);
          if (img.current) {
            img.current.style.width = `${z.baseW}px`;
            img.current.style.height = `${z.baseH}px`;
            img.current.style.transform = `translate(${z.tx}px, ${z.ty}px) scale(${z.s})`;
          }
        };
        apply(0);
        const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        if (reduced) apply(1);
        else {
          await new Promise<void>((resolve) => {
            sp = spring(0, SPRINGS.camera, apply);
            sp.to(1, { onRest: resolve });
          });
        }
        if (dead) return;
        setStep("saving");
        await setHairSource(from, box);
        if (!dead) doneRef.current();
      } catch (e) {
        if (!dead) errRef.current(e instanceof Error ? e.message : "Couldn't frame your photo. Try another one.");
      }
    })();
    return () => {
      dead = true;
      sp?.stop();
    };
  }, [url, from]);

  return (
    <div data-testid="hair-framing">
      <Frame frameRef={frame}>
        {/* Laid out to fit the frame, then scaled and moved by the zoom. */}
        <img ref={img} src={url} alt="Your photo, zooming in on your face and hair" className="absolute top-0 left-0 max-w-none origin-top-left" style={size ? undefined : { width: "100%" }} draggable={false} />
        {step === "finding" && (
          <div className="absolute inset-x-0 bottom-0 z-[5] flex justify-center bg-gradient-to-t from-black/40 to-transparent px-4 pt-10 pb-4" role="status">
            <span className="flex items-center gap-2 rounded-pin bg-canvas/90 px-3 py-1.5 text-small text-ink">
              <Spinner size={14} /> Finding your face
            </span>
          </div>
        )}
      </Frame>
      <p role="status" className="mt-4 text-small text-ink-2">
        {step === "finding" ? "Finding your face on this device." : step === "zooming" ? "Zooming in on your face and hair." : "Saving your close-up."}
      </p>
      <Button variant="ghost" size="sm" className="mt-2" onClick={onOther}>
        Use a different photo
      </Button>
    </div>
  );
}

function Ready({ status, onUsage, onChangePhoto, onDeleted }: { status: HairStatusDTO; onUsage: (u: HairStatusDTO["usage"]) => void; onChangePhoto: () => void; onDeleted: () => void }) {
  const [dept, setDept] = useState<HairDepartment | "all">(() => hairDepartmentOf(status.frame));
  const [results, setResults] = useState<Record<string, string | null>>(status.results);
  const [selected, setSelected] = useState<string | null>(null);
  const [making, setMaking] = useState<{ id: string; waiting: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const stage = useRef<HTMLDivElement>(null);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  /** On a phone the chips sit below the picture: bring the picture back into view when a style is chosen. */
  const showStage = () => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    stage.current?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
  };
  const blocked = !status.provider ? "key" : !status.rendering ? "off" : null;
  const source = status.sourceUrl!;
  const resultUrl = selected ? results[selected] : null;
  const tried = HAIRSTYLES.filter((s) => results[s.id]);

  const tryStyle = async (id: string, regenerate = false) => {
    setSelected(id);
    showStage();
    setError(null);
    if (results[id] && !regenerate) return;
    if (blocked) return;
    for (let tries = 0; ; tries++) {
      setMaking({ id, waiting: tries > 0 });
      try {
        const r = await requestHair(id, regenerate);
        if (!alive.current) return;
        onUsage(r.usage);
        await preloadFrames([r.imageUrl]);
        if (!alive.current) return;
        setResults((m) => ({ ...m, [id]: r.imageUrl }));
        setMaking(null);
        return;
      } catch (e) {
        if (!alive.current) return;
        const err = e instanceof PortraitClientError ? e : new PortraitClientError("Couldn't reach the server. Try again.", "unknown");
        if (err.code === "busy" && tries < BUSY_RETRIES) {
          await new Promise((r) => setTimeout(r, BUSY_RETRY_MS));
          if (!alive.current) return;
          continue;
        }
        setError(err.message);
        setMaking(null);
        return;
      }
    }
  };

  const del = async () => {
    try {
      await clearHairSource();
      onDeleted();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That couldn't be deleted. Try again.");
    }
  };

  const label = selected ? hairStyleById(selected)?.label : null;
  return (
    <div data-testid="hair-ready">
      <Frame frameRef={stage}>
        {resultUrl && making?.id !== selected ? (
          <div className="absolute inset-0" data-testid="hair-result">
            <CompareSlider
              beforeLabel="Now"
              afterLabel={label ?? "New style"}
              initial={50}
              before={<img src={source} alt="You now (close-up)" className="size-full object-cover" draggable={false} />}
              after={<img src={resultUrl} alt={`You with ${label?.toLowerCase()} (AI illustration)`} className="size-full object-cover" draggable={false} />}
            />
          </div>
        ) : (
          <img src={source} alt="You now (close-up)" className={cn("absolute inset-0 size-full object-cover", making && "opacity-60")} draggable={false} />
        )}
        {making && (
          <div className="absolute inset-0 z-[5] grid place-items-center" role="status">
            <Spinner size={22} />
          </div>
        )}
      </Frame>

      <p aria-live="polite" role="status" className="mt-3 min-h-5 text-small text-ink-2">
        {making ? (making.waiting ? "Waiting for another render to finish." : `Trying ${label?.toLowerCase()}. Usually 15 to 40 seconds.`) : resultUrl ? HAIR_NOTE : selected && blocked ? null : "Tap a style to see yourself in it."}
        {!making && selected && !resultUrl && blocked === "key" && "This needs a Gemini key. Add one in Me > AI."}
        {!making && selected && !resultUrl && blocked === "off" && "New renders are off. Turn on “Make new portraits and try-ons” in Me > AI to try styles."}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-danger">
          {error}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Show styles for">
        {(["men", "women", "all"] as const).map((d) => (
          <Chip key={d} selected={dept === d} onClick={() => setDept(d)}>
            {d === "men" ? "Men's" : d === "women" ? "Women's" : "All"}
          </Chip>
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-2" aria-label="Hairstyles">
        {stylesFor(dept).map((s) => (
          <li key={s.id}>
            <Chip selected={selected === s.id} disabled={Boolean(making)} onClick={() => void tryStyle(s.id)} data-testid={`hair-style-${s.id}`}>
              {s.label}
              {results[s.id] && <span className="sr-only"> (tried)</span>}
              {results[s.id] && <span aria-hidden className="ml-1.5 inline-block size-1.5 rounded-full bg-current opacity-60" />}
            </Chip>
          </li>
        ))}
      </ul>

      {tried.length >= 2 && (
        <section aria-label="Styles you've tried" className="mt-6">
          <h3 className="display text-subheading text-ink">Compare</h3>
          <ul className="mt-3 grid grid-cols-3 gap-2" data-testid="hair-compare">
            <li>
              <figure className="min-w-0">
                <div className="aspect-[4/5] overflow-hidden rounded-[4px] border border-line">
                  <img src={source} alt="Your close-up" className="size-full object-cover" draggable={false} />
                </div>
                <figcaption className="mt-1 text-center text-[12px] text-ink-3">Now</figcaption>
              </figure>
            </li>
            {tried.map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => {
                    setSelected(s.id);
                    showStage();
                  }} aria-label={`Show ${s.label}`} aria-pressed={selected === s.id} className="block w-full min-w-0 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
                  <div className={cn("aspect-[4/5] overflow-hidden rounded-[4px] border", selected === s.id ? "border-ink" : "border-line")}>
                    <img src={results[s.id]!} alt={`You with ${s.label.toLowerCase()} (AI illustration)`} className="size-full object-cover" draggable={false} />
                  </div>
                  <span className="mt-1 block text-center text-[12px] text-ink-2">{s.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mt-5 flex flex-wrap gap-2">
        {resultUrl && (
          <a href={resultUrl} download={`hairstyle-${selected}`} className={buttonClass({ variant: "secondary", size: "sm" })}>
            Save image
          </a>
        )}
        {resultUrl && !blocked && (
          <Button variant="ghost" size="sm" disabled={Boolean(making)} onClick={() => void tryStyle(selected!, true)}>
            Make another take
          </Button>
        )}
        <Button variant="ghost" size="sm" disabled={Boolean(making)} onClick={onChangePhoto}>
          Use a different photo
        </Button>
        <Button variant="ghost" size="sm" disabled={Boolean(making)} onClick={() => void del()}>
          Delete my hair photo
        </Button>
      </div>
    </div>
  );
}

/** The 4:5 studio frame the close-up lives in (light pane, dark crop corners). */
function Frame({ children, frameRef }: { children: React.ReactNode; frameRef?: React.Ref<HTMLDivElement> }) {
  return (
    <div ref={frameRef} className="relative w-full overflow-hidden rounded-[4px] shadow-2" style={{ aspectRatio: FRAME_RATIO }}>
      <div data-theme="light" className="absolute inset-0 overflow-hidden rounded-[inherit] bg-canvas text-ink">
        {children}
        <CropCorners inset={10} size={12} className="z-[6]" />
      </div>
    </div>
  );
}
