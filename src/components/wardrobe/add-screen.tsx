"use client";
/* eslint-disable @next/next/no-img-element -- local object-URL previews */
import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button, Spinner, cn } from "@/components/ui";
import { FloatingProduct, HangerRail, HudLabel, MetaBlock, Stage } from "@/components/studio";
import { CameraIcon, CheckIcon, MirrorIcon, type IconProps } from "@/components/room/icons";
import { CATEGORY_GROUPS, CATEGORY_SUGGESTIONS, GROUP_LABELS, categorySuggestions, imageUrl, visibleGroups } from "@/lib/wardrobe/constants";
import { useIndianWear } from "@/lib/wardrobe/use-indian-wear";
import type { CategoryGroup } from "@/lib/db/schema";
import type { Item } from "@/lib/wardrobe/filters";
import { ApiError, itemsApi, type AiStatus, type CleanupStatus, type LinkMeta } from "./client-api";
import { Field, Segmented, SectionLabel, fieldCls } from "./controls";
import { bgRemovalEnabled, downscale, removeBackgroundSafe, runPool, setBgRemovalEnabled } from "./image-tools";
import { LinkIcon, PhotosIcon } from "./intake-icons";
import { IMAGE_ACCEPT, isImageFile, toBrowserReadableAll } from "@/lib/heic-client";

export type AddMode = "single" | "bulk" | "link" | "outfit";

/** A waiting piece, as shown on the pending rail. */
export type PendingThumb = { id: string; name: string; src: string | null; hex: string | null };

const MODES: { id: AddMode; label: string; blurb: string; icon: ComponentType<IconProps> }[] = [
  { id: "single", label: "Photo", blurb: "One piece, shot flat or on a hanger.", icon: CameraIcon },
  { id: "bulk", label: "Bulk", blurb: "Your whole camera roll, 50 photos at a time.", icon: PhotosIcon },
  { id: "link", label: "Link", blurb: "Paste a product page. It goes to your wishlist.", icon: LinkIcon },
  { id: "outfit", label: "Outfit", blurb: "A mirror selfie, split into separate pieces.", icon: MirrorIcon },
];

type GoReview = (opts?: { linkIntent?: "owned" | "wishlist" }) => void;

/**
 * Add: studio intake. Four ways in (camera, camera roll, product link, mirror selfie) on one segmented control;
 * the capture area is a large studio stage with crop corners. Everything new waits on the pending rail until it
 * is reviewed.
 */
export function AddScreen({ mode, next, pendingCount, pending = [], aiOn }: { mode: AddMode; next: string | null; pendingCount: number; pending?: PendingThumb[]; aiOn: boolean }) {
  const router = useRouter();
  const [bgOn, setBgOn] = useState(true);
  // Read the per-device preference after mount (localStorage is client-only).
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setBgOn(bgRemovalEnabled()), []);

  const qs = useCallback(
    (extra: Record<string, string | undefined>) => {
      const p = new URLSearchParams();
      if (next) p.set("next", next);
      for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
      const s = p.toString();
      return s ? `?${s}` : "";
    },
    [next],
  );

  const goReview: GoReview = useCallback((opts) => router.push(`/add/review${qs({ linkIntent: opts?.linkIntent })}`), [router, qs]);
  const idx = MODES.findIndex((m) => m.id === mode);
  const current = MODES[idx];

  return (
    <main className="w-full px-4 pb-24 pt-6 md:px-10 md:pt-10">
      <header className="flex flex-col gap-x-10 gap-y-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="hud">New piece</p>
          <h1 className="display mt-2 text-hero text-ink">Add a piece</h1>
          <p className="mt-3 max-w-[36rem] text-body text-ink-2">Photograph it, upload photos, or paste a product link. New pieces wait for review before they join the rail.</p>
        </div>

        <nav aria-label="Ways to add" className="w-full lg:w-auto">
          <ul role="list" className="grid grid-cols-4 gap-0.5 rounded-control border border-control p-0.5">
            {MODES.map((m) => {
              const on = mode === m.id;
              const Icon = m.icon;
              return (
                <li key={m.id}>
                  <button
                    type="button"
                    aria-current={on ? "page" : undefined}
                    onClick={() => router.replace(`/add${qs({ mode: m.id })}`, { scroll: false })}
                    className={cn(
                      "flex min-h-12 w-full items-center justify-center gap-2 rounded-[4px] px-2 text-small font-medium lg:px-5",
                      "transition-[background-color,color,transform] duration-[var(--dur-quick)] ease-[var(--ease)] active:scale-[0.97] active:duration-75",
                      "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
                      on ? "bg-inverse text-on-inverse" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
                    )}
                  >
                    <Icon size={18} className="max-[379px]:hidden" />
                    {m.label}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      </header>

      {!aiOn && (
        <p className="mt-6 max-w-3xl border-l-2 border-line-strong pl-3 text-small text-ink-2">
          <span className="hud mr-2 text-ink">AI off</span>
          AI tagging is off because your account has no AI key. Add a Gemini or Anthropic key in Me → AI (either works). You can still add pieces and tag them by hand
          {mode === "outfit" ? ", but outfit splitting needs AI, so add those pieces one at a time." : "."}
        </p>
      )}

      <section aria-labelledby="add-stage-title" className="mt-6">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="add-stage-title" className="text-body font-semibold text-ink">
            {current?.label}
          </h2>
          <p className="text-small text-ink-2">{current?.blurb}</p>
        </div>
        {mode === "single" && <SinglePanel bgOn={bgOn} goReview={goReview} step={idx} aiOn={aiOn} />}
        {mode === "bulk" && <BulkPanel bgOn={bgOn} goReview={goReview} step={idx} aiOn={aiOn} />}
        {mode === "link" && <LinkPanel bgOn={bgOn} goReview={goReview} step={idx} aiOn={aiOn} />}
        {mode === "outfit" && <OutfitPanel bgOn={bgOn} goReview={goReview} disabled={!aiOn} step={idx} aiOn={aiOn} />}
      </section>

      {pendingCount > 0 && (
        <section aria-labelledby="pending-title" className="mt-12 border-t border-line pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="pending-title" className="flex items-baseline gap-2">
                <span className="text-subheading font-semibold text-ink">Waiting for review</span>
                <span className="mono text-small text-ink-3">{String(pendingCount).padStart(2, "0")}</span>
              </h2>
              <p className="mt-0.5 text-small text-ink-2">Check the tags, then hang them on the rail.</p>
            </div>
            <Button size="sm" onClick={() => goReview()}>
              Review {pendingCount} {pendingCount === 1 ? "piece" : "pieces"}
            </Button>
          </div>
          {pending.length > 0 && (
            <HangerRail
              className="mt-5"
              label="Waiting for review"
              itemWidth={112}
              height={120}
              items={pending.map((p) => ({ id: p.id, name: p.name, src: p.src ?? undefined, swatch: p.hex ?? undefined }))}
            />
          )}
        </section>
      )}

      <label className="mt-10 flex max-w-3xl cursor-pointer items-start gap-3 border-t border-line pt-6 text-small text-ink-2">
        <input
          type="checkbox"
          checked={bgOn}
          onChange={(e) => {
            setBgOn(e.target.checked);
            setBgRemovalEnabled(e.target.checked);
          }}
          className="mt-0.5 size-5 shrink-0 accent-[var(--ink)]"
        />
        <span>
          <span className="text-ink">Clean up photos</span>
          <span className="mt-0.5 block text-ink-3">Turns each photo into an upright product shot on a clean background with AI (counts towards today’s renders). Your own photo is kept. Without AI it removes the background on this device.</span>
        </span>
      </label>
    </main>
  );
}

/* Shared parts */

function AiNote({ ai }: { ai: AiStatus | null }) {
  if (!ai || ai.ok) return null;
  return <p className="text-small text-ink-3">{ai.message}</p>;
}

/** The intake stage: the studio sweep with crop corners, a HUD step label and a readout of what will happen. */
function IntakeStage({ step, aiOn, bgOn, over, className, children, ...drop }: { step: number; aiOn: boolean; bgOn: boolean; over?: boolean; className?: string; children: ReactNode } & Pick<React.HTMLAttributes<HTMLDivElement>, "onDragOver" | "onDragLeave" | "onDrop">) {
  const m = MODES[step];
  return (
    <div {...drop} className="relative">
      <Stage
        className={cn("flex min-h-[420px] flex-col items-center justify-center px-6 pb-12 pt-16 text-center md:min-h-[520px]", over && "shadow-[inset_0_0_0_2px_var(--ink)]", className)}
        label={<HudLabel>{`${String(step + 1).padStart(2, "0")} ${m?.label ?? ""}`}</HudLabel>}
        meta={<MetaBlock lines={[["clean-up", bgOn ? "on" : "off"], ["ai tags", aiOn ? "on" : "off"]]} />}
        metaHideOnPhone
      >
        {children}
      </Stage>
    </div>
  );
}

function Progress({ title, detail, progress }: { title: string; detail?: string; progress?: number }) {
  return (
    <div className="flex w-full max-w-sm flex-col items-center gap-3 text-center" aria-live="polite">
      <Spinner size={24} label={title} />
      <p className="text-subheading text-ink">{title}</p>
      {detail && <p className="text-small text-ink-3">{detail}</p>}
      {progress != null && <ProgressBar value={progress} />}
    </div>
  );
}

function ProgressBar({ value }: { value: number }) {
  return (
    <div className="h-0.5 w-full overflow-hidden bg-line-strong" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
      <div className="h-full origin-left bg-ink transition-transform duration-500 ease-[var(--ease)] motion-reduce:transition-none" style={{ transform: `scaleX(${value})` }} />
    </div>
  );
}

function PickButton({
  children,
  capture,
  multiple,
  onFiles,
  variant = "primary",
  icon,
  disabled,
  className,
}: {
  children: ReactNode;
  capture?: boolean;
  multiple?: boolean;
  onFiles: (f: File[]) => void;
  variant?: "primary" | "secondary";
  icon?: ReactNode;
  disabled?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept={IMAGE_ACCEPT}
        multiple={multiple}
        {...(capture ? { capture: "environment" as const } : {})}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []).filter(isImageFile);
          e.target.value = "";
          // HEIC → JPEG for browsers that can't show it (no-op elsewhere), so previews and cutouts work.
          if (files.length) void toBrowserReadableAll(files).then(onFiles);
        }}
      />
      <Button type="button" variant={variant} size="lg" icon={icon} disabled={disabled} className={className} onClick={() => ref.current?.click()}>
        {children}
      </Button>
    </>
  );
}

/** The big quiet glyph in an empty stage. */
function StageGlyph({ icon: Icon }: { icon: ComponentType<IconProps> }) {
  return (
    <span aria-hidden className="mb-6 grid size-20 place-items-center rounded-full border border-line-strong text-ink-3">
      <Icon size={32} />
    </span>
  );
}

/** Background-remove server-side images (link + outfit crops) on-device and attach the cutouts. Best effort. */
async function attachCutouts(items: Item[], onProgress: (done: number) => void) {
  let done = 0;
  for (const it of items) {
    const src = imageUrl(it.originalImage);
    if (src && !it.cutoutImage) {
      const cut = await removeBackgroundSafe(src);
      if (cut) await itemsApi.uploadCutout(it.id, cut).catch(() => undefined);
    }
    onProgress(++done);
  }
}

/**
 * The AI clean-up (server) is the preferred cutout. When it couldn't run (no Gemini key, today's render cap, a failed
 * render) fall back to on-device background removal, as before. Best effort: the piece keeps its photo either way.
 */
async function cutOutIfNeeded(res: { item: Item; cleanup?: CleanupStatus }, original: Blob, bgOn: boolean, onStart?: () => void) {
  if (!bgOn || res.item.cutoutImage || res.cleanup?.ok) return;
  onStart?.();
  const cut = await removeBackgroundSafe(original);
  if (cut) await itemsApi.uploadCutout(res.item.id, cut).catch(() => undefined);
}

/* Single photo */

type PanelProps = { bgOn: boolean; goReview: GoReview; step: number; aiOn: boolean };

function SinglePanel({ bgOn, goReview, step, aiOn }: PanelProps) {
  const [stage, setStage] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ai, setAi] = useState<AiStatus | null>(null);

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const run = async (file: File) => {
    setError(null);
    setPreview(URL.createObjectURL(file));
    try {
      setStage("Preparing the photo");
      const original = await downscale(file);
      setStage(bgOn ? "Cleaning up and tagging the piece" : "Tagging the piece");
      const res = await itemsApi.ingestPhoto(original, null, { clean: bgOn });
      setAi(res.ai);
      await cutOutIfNeeded(res, original, bgOn, () => setStage("Removing the background"));
      goReview();
    } catch (e) {
      setError((e as Error).message);
      setStage(null);
    }
  };

  return (
    <IntakeStage step={step} aiOn={aiOn} bgOn={bgOn}>
      {preview ? (
        <div className="flex w-full flex-col items-center gap-8">
          <FloatingProduct src={preview} lift={10} className={cn("w-[min(62vw,280px)] transition-opacity duration-[var(--dur-move)]", stage && "opacity-70")} imgClassName="rounded-panel object-contain" />
          {stage ? (
            <div className="flex flex-col items-center gap-3">
              <Progress title={`${stage}…`} />
              <AiNote ai={ai} />
            </div>
          ) : (
            error && <SingleActions run={run} error={error} />
          )}
        </div>
      ) : (
        <>
          <StageGlyph icon={CameraIcon} />
          <h3 className="display text-heading text-ink">Photograph one piece</h3>
          <p className="mt-2 max-w-sm text-small text-ink-2">Use good light and a plain floor or bed. One piece per photo.</p>
          <SingleActions run={run} error={error} />
        </>
      )}
    </IntakeStage>
  );
}

function SingleActions({ run, error, disabled }: { run: (f: File) => void; error: string | null; disabled?: boolean }) {
  return (
    <div className="mt-8 flex w-full max-w-sm flex-col items-stretch gap-3 sm:max-w-none sm:flex-row sm:justify-center">
      <PickButton capture icon={<CameraIcon size={20} />} disabled={disabled} onFiles={(f) => run(f[0])}>
        Take photo
      </PickButton>
      <PickButton variant="secondary" disabled={disabled} onFiles={(f) => run(f[0])}>
        Choose from library
      </PickButton>
      {error && (
        <p role="alert" className="text-small text-danger sm:basis-full">
          {error}
        </p>
      )}
    </div>
  );
}

/* Bulk */

type BulkFile = { key: string; file: File; preview: string; state: "queued" | "cutout" | "uploading" | "done" | "error"; error?: string };
const BULK_LABEL: Record<BulkFile["state"], string> = { queued: "Queued", cutout: "Cutting out", uploading: "Cleaning up", done: "Done", error: "Failed" };

function BulkPanel({ bgOn, goReview, step, aiOn }: PanelProps) {
  const [files, setFiles] = useState<BulkFile[]>([]);
  const [running, setRunning] = useState(false);
  const [over, setOver] = useState(false);
  const [aiNote, setAiNote] = useState<AiStatus | null>(null);
  const urls = useRef<string[]>([]);

  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const add = (list: File[]) => {
    const fresh = list
      .filter(isImageFile)
      .map((file, i) => {
        const preview = URL.createObjectURL(file);
        urls.current.push(preview);
        return { key: `${Date.now()}-${i}-${file.name}`, file, preview, state: "queued" as const };
      });
    setFiles((f) => [...f, ...fresh]);
  };

  const patch = (key: string, p: Partial<BulkFile>) => setFiles((fs) => fs.map((f) => (f.key === key ? { ...f, ...p } : f)));

  const start = async () => {
    setRunning(true);
    const todo = files.filter((f) => f.state === "queued" || f.state === "error");
    await runPool(todo, 3, async (f) => {
      try {
        const original = await downscale(f.file);
        patch(f.key, { state: "uploading" });
        const res = await itemsApi.ingestPhoto(original, null, { clean: bgOn });
        if (!res.ai.ok) setAiNote(res.ai);
        await cutOutIfNeeded(res, original, bgOn, () => patch(f.key, { state: "cutout" }));
        patch(f.key, { state: "done" });
      } catch (e) {
        patch(f.key, { state: "error", error: e instanceof ApiError ? e.message : "Upload failed" });
      }
    });
    setRunning(false);
  };

  const done = files.filter((f) => f.state === "done").length;
  const failed = files.filter((f) => f.state === "error").length;
  const total = files.length;
  const finished = total > 0 && !running && done + failed === total;

  return (
    <div className="flex flex-col gap-5">
      <IntakeStage
        step={step}
        aiOn={aiOn}
        bgOn={bgOn}
        over={over}
        className="min-h-[340px] md:min-h-[420px]"
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void toBrowserReadableAll(Array.from(e.dataTransfer.files).filter(isImageFile)).then(add);
        }}
      >
        <StageGlyph icon={PhotosIcon} />
        <h3 className="display text-heading text-ink">Drop photos here</h3>
        <p className="mx-auto mt-2 max-w-xs text-small text-ink-2">Or select them. Three photos are processed at a time.</p>
        <div className="mt-8">
          <PickButton multiple onFiles={add} variant={total ? "secondary" : "primary"}>
            {total ? "Add more photos" : "Select photos"}
          </PickButton>
        </div>
      </IntakeStage>

      {total > 0 && (
        <>
          <div className="flex flex-col gap-2">
            <div className="flex min-h-11 items-center justify-between gap-3">
              <span className="hud text-ink-2" aria-live="polite">
                {done} of {total} processed{failed ? `, ${failed} failed` : ""}
              </span>
              {!running && !finished && (
                <Button variant="ghost" size="sm" onClick={() => setFiles((f) => f.filter((x) => x.state === "done"))}>
                  Clear
                </Button>
              )}
            </div>
            <ProgressBar value={total ? done / total : 0} />
          </div>
          <ul role="list" className="grid grid-cols-3 gap-2 sm:grid-cols-5 md:grid-cols-8">
            {files.map((f) => (
              <li key={f.key} className="relative aspect-square overflow-hidden rounded-panel bg-surface-2">
                <img src={f.preview} alt="" className={cn("h-full w-full object-cover transition-opacity", f.state === "done" ? "opacity-100" : "opacity-55")} />
                <span
                  className={cn(
                    "mono absolute inset-x-1 bottom-1 inline-flex items-center justify-center gap-1 rounded-pin bg-surface/90 px-1.5 py-0.5 text-[11px]",
                    f.state === "error" ? "text-danger" : f.state === "done" ? "text-ok" : "text-ink-2",
                  )}
                  title={f.error}
                >
                  {f.state === "done" && <CheckIcon size={12} />}
                  {BULK_LABEL[f.state]}
                </span>
              </li>
            ))}
          </ul>
          <AiNote ai={aiNote} />
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {!finished && (
              <Button size="lg" loading={running} disabled={running} onClick={start}>
                {running ? "Processing…" : failed ? "Retry failed" : `Process ${total} ${total === 1 ? "photo" : "photos"}`}
              </Button>
            )}
            {finished && failed > 0 && (
              <Button size="lg" variant="secondary" onClick={start}>
                Retry {failed} failed
              </Button>
            )}
            {done > 0 && !running && (
              <Button size="lg" variant={finished ? "primary" : "secondary"} onClick={() => goReview()}>
                Review {done} {done === 1 ? "piece" : "pieces"}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/* Product link */

function LinkPanel({ bgOn, goReview, step, aiOn }: PanelProps) {
  const [url, setUrl] = useState("");
  const [intent, setIntent] = useState<"wishlist" | "owned">("wishlist");
  const [stage, setStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState<LinkMeta | null>(null);

  const submit = async () => {
    setError(null);
    setManual(null);
    setStage("Fetching the product page");
    try {
      const res = await itemsApi.ingestLink(url);
      if (bgOn && res.item.originalImage) {
        setStage("Removing the background");
        await attachCutouts([res.item], () => undefined);
      }
      goReview({ linkIntent: intent });
    } catch (e) {
      setStage(null);
      setError((e as Error).message);
      const meta = e instanceof ApiError ? (e.data.meta as LinkMeta | null | undefined) : undefined;
      setManual({ name: meta?.name ?? null, brand: meta?.brand ?? null, image: null, price: meta?.price ?? null, currency: meta?.currency ?? null, sourceUrl: meta?.sourceUrl ?? (/^https?:\/\//.test(url) ? url : undefined) });
    }
  };

  if (stage)
    return (
      <IntakeStage step={step} aiOn={aiOn} bgOn={bgOn}>
        <Progress title={`${stage}…`} detail="The page is fetched by the server, without your cookies." />
      </IntakeStage>
    );

  return (
    <div className="flex flex-col gap-5">
      <IntakeStage step={step} aiOn={aiOn} bgOn={bgOn} className="min-h-[360px] md:min-h-[440px]">
        <StageGlyph icon={LinkIcon} />
        <form
          className="flex w-full max-w-xl flex-col gap-4 text-left"
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim()) void submit();
          }}
        >
          <label className="hud text-ink-2" htmlFor="product-url">
            Product link
          </label>
          <div className="relative">
            <LinkIcon size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3" />
            <input
              id="product-url"
              type="url"
              inputMode="url"
              required
              placeholder="https://"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className={cn(fieldCls, "h-14 min-h-14 pl-10 pr-4")}
            />
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-1.5">
              <span className="hud text-ink-2">Save to</span>
              <Segmented
                label="Save to"
                value={intent}
                onChange={setIntent}
                options={[
                  ["wishlist", "Wishlist"],
                  ["owned", "I own this"],
                ]}
              />
            </div>
            <Button type="submit" size="lg" className="sm:self-end">
              Fetch
            </Button>
          </div>
        </form>
      </IntakeStage>
      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
      {manual && <ManualEntry initial={manual} intent={intent} onDone={() => goReview({ linkIntent: intent })} />}
    </div>
  );
}

function ManualEntry({ initial, intent, onDone }: { initial: LinkMeta; intent: "owned" | "wishlist"; onDone: () => void }) {
  const [name, setName] = useState(initial.name ?? "");
  const [brand, setBrand] = useState(initial.brand ?? "");
  const [price, setPrice] = useState(initial.price != null ? String(initial.price) : "");
  const [currency, setCurrency] = useState(initial.currency ?? "CAD");
  const [group, setGroup] = useState<CategoryGroup>("top");
  const [category, setCategory] = useState(CATEGORY_SUGGESTIONS.top[0]);
  const indian = useIndianWear().on;
  const mainGroups = visibleGroups([group], indian);
  const moreGroups = CATEGORY_GROUPS.filter((g) => !mainGroups.includes(g));
  const categories = categorySuggestions(group, indian);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex max-w-2xl flex-col gap-4 border-t border-line pt-5">
      <div>
        <SectionLabel as="h2">Enter the details</SectionLabel>
        <p className="mt-1.5 text-small text-ink-2">Add the details yourself. You can add a photo later.</p>
      </div>
      <Field label="Name">
        <input className={fieldCls} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Brand">
        <input className={fieldCls} value={brand} onChange={(e) => setBrand(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Group">
          <select
            className={fieldCls}
            value={group}
            onChange={(e) => {
              const g = e.target.value as CategoryGroup;
              setGroup(g);
              setCategory(CATEGORY_SUGGESTIONS[g][0]);
            }}
          >
            {mainGroups.map((g) => (
              <option key={g} value={g}>
                {GROUP_LABELS[g]}
              </option>
            ))}
            {moreGroups.length > 0 && (
              <optgroup label="More">
                {moreGroups.map((g) => (
                  <option key={g} value={g}>
                    {GROUP_LABELS[g]}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </Field>
        <Field label="Category">
          <select className={fieldCls} value={category} onChange={(e) => setCategory(e.target.value)}>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-[1fr_96px] gap-3">
        <Field label="Price">
          <input className={fieldCls} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <Field label="Currency">
          <select className={fieldCls} value={currency} onChange={(e) => setCurrency(e.target.value)}>
            <option>CAD</option>
            <option>INR</option>
            <option>USD</option>
          </select>
        </Field>
      </div>
      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
      <Button
        loading={busy}
        className="self-start"
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const p = parseFloat(price);
            await itemsApi.create({
              name: name.trim(),
              brand: brand.trim() || null,
              categoryGroup: group,
              category,
              price: Number.isFinite(p) ? p : null,
              currency,
              sourceUrl: initial.sourceUrl ?? null,
              status: "pending_review",
            });
            onDone();
          } catch (e) {
            setError((e as Error).message);
            setBusy(false);
          }
        }}
      >
        Save to {intent === "owned" ? "wardrobe" : "wishlist"} review
      </Button>
    </div>
  );
}

/* Outfit (mirror selfie) */

function OutfitPanel({ bgOn, goReview, disabled, step, aiOn }: PanelProps & { disabled: boolean }) {
  const [stage, setStage] = useState<{ title: string; progress?: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (file: File) => {
    setError(null);
    try {
      setStage({ title: "Finding each piece" });
      const res = await itemsApi.ingestOutfit(await downscale(file, 2400));
      if (bgOn) {
        const title = `Found ${res.items.length}. Removing backgrounds`;
        setStage({ title, progress: 0 });
        await attachCutouts(res.items, (n) => setStage({ title, progress: n / res.items.length }));
      }
      goReview();
    } catch (e) {
      setStage(null);
      setError((e as Error).message);
    }
  };

  if (stage)
    return (
      <IntakeStage step={step} aiOn={aiOn} bgOn={bgOn}>
        <Progress title={`${stage.title}…`} progress={stage.progress} />
      </IntakeStage>
    );
  return (
    <IntakeStage step={step} aiOn={aiOn} bgOn={bgOn}>
      <StageGlyph icon={MirrorIcon} />
      <h3 className="display text-heading text-ink">Photograph your outfit</h3>
      <p className="mt-2 max-w-md text-small text-ink-2">Stand in front of a mirror. A full-length shot works best. Each piece you are wearing becomes its own card to review. The photo of you is not kept.</p>
      <SingleActions run={run} error={error} disabled={disabled} />
    </IntakeStage>
  );
}
