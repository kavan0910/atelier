"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Chip, Sheet, cn } from "@/components/ui";
import { FloatingProduct, GhostTitle, HangerRail, HudLabel, MetaBlock, Stage } from "@/components/studio";
import {
  SPRINGS,
  project,
  spring,
  velocityTracker,
  type Spring,
} from "@/components/room/spring";
import { CheckIcon, CloseIcon, EditIcon } from "@/components/room/icons";
import { useReducedMotion } from "@/components/shell/motion-prefs";
import { GROUP_LABELS, imageUrl } from "@/lib/wardrobe/constants";
import type { Item } from "@/lib/wardrobe/filters";
import { itemsApi } from "./client-api";
import { Segmented } from "./controls";
import { ItemEditor, diffDraft, toDraft, type ItemDraft } from "./item-editor";
import { PhotoTools, ProductMatch } from "./product-match";

type Target = "owned" | "wishlist";
const SWIPE_AT = 110;
const HINT_AT = 40;

/**
 * The review queue, as a product page: the piece at the front floats on the studio stage with its name set huge
 * beside it; the rest wait on a small rail. Swipe the piece right (or Keep, or →) to hang it in the wardrobe or
 * wishlist; swipe left (or Discard, or ←) to remove it. The swipe tracks the finger 1:1, projects the flick's
 * momentum, and hands its velocity to the spring, so a short fast flick counts.
 */
export function ReviewQueue({
  initial,
  next,
  linkIntent,
}: {
  initial: Item[];
  next: string | null;
  linkIntent: Target | null;
}) {
  const router = useRouter();
  const reduced = useReducedMotion();
  const [queue, setQueue] = useState(initial);
  const [drafts, setDrafts] = useState<Record<string, ItemDraft>>({});
  const [targets, setTargets] = useState<Record<string, Target>>({});
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState({ kept: 0, discarded: 0 });
  const [hint, setHint] = useState<null | "keep" | "discard">(null);
  const [matchSkipped, setMatchSkipped] = useState<Record<string, true>>({});

  /** A piece changed on the server (new photo from a product match, a clean-up): swap it in, keep the edits. */
  const replaceItem = useCallback((it: Item) => {
    setQueue((q) => q.map((x) => (x.id === it.id ? it : x)));
    setDrafts((d) => (d[it.id] ? { ...d, [it.id]: { ...d[it.id], name: it.name, sourceUrl: it.sourceUrl } } : d));
  }, []);

  const card = useRef<HTMLDivElement>(null);
  const sp = useRef<Spring | null>(null);
  const hintRef = useRef<typeof hint>(null);
  const drag = useRef<{
    grab: number;
    tracker: ReturnType<typeof velocityTracker>;
    id: number;
  } | null>(null);

  const current = queue[0];
  const draft = current ? (drafts[current.id] ?? toDraft(current)) : null;
  const target: Target = current
    ? (targets[current.id] ??
      (current.sourceUrl ? (linkIntent ?? "wishlist") : "owned"))
    : "owned";
  const total = queue.length + done.kept + done.discarded;

  // One spring drives the piece's x; a small tilt follows x, like a product pushed off the stage.
  useEffect(() => {
    const apply = (x: number) => {
      const el = card.current;
      if (el)
        el.style.transform =
          Math.abs(x) < 0.01
            ? ""
            : `translateX(${x.toFixed(2)}px) rotate(${(x / 30).toFixed(3)}deg)`;
      const h = x > HINT_AT ? "keep" : x < -HINT_AT ? "discard" : null;
      if (h !== hintRef.current) {
        hintRef.current = h;
        setHint(h);
      }
    };
    const s = spring(0, SPRINGS.ui, apply);
    sp.current = s;
    return () => s.stop();
  }, []);

  // A new piece comes off the hook: it starts centred (after the previous card has left).
  const currentId = current?.id;
  useEffect(() => {
    sp.current?.set(0);
  }, [currentId]);

  const finish = useCallback(() => {
    router.push(next ?? "/wardrobe");
    router.refresh();
  }, [router, next]);

  const decide = useCallback(
    async (keep: boolean, velocity = 0) => {
      if (!current || busy) return;
      setBusy(true);
      setError(null);
      const s = sp.current;
      const away = (keep ? 1 : -1) * ((card.current?.offsetWidth ?? 360) + 160);
      if (s) {
        if (reduced) s.set(0);
        else
          s.to(away, {
            velocity: Math.sign(away) === Math.sign(velocity) ? velocity : 0,
            config: { damping: 1, response: 0.32 },
          });
      }
      try {
        if (keep) {
          const d = drafts[current.id];
          await itemsApi.patch(current.id, {
            ...(d ? diffDraft(current, d) : {}),
            status: target,
          });
        } else {
          await itemsApi.remove(current.id);
        }
        if (!reduced) await new Promise((r) => setTimeout(r, 220));
        setQueue((q) => q.slice(1));
        setDone((x) =>
          keep
            ? { ...x, kept: x.kept + 1 }
            : { ...x, discarded: x.discarded + 1 },
        );
      } catch (e) {
        setError((e as Error).message);
        s?.to(0, { config: SPRINGS.ui });
      } finally {
        setBusy(false);
      }
    },
    [current, busy, drafts, target, reduced],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        editing ||
        (e.target as HTMLElement)?.closest?.("input,textarea,select")
      )
        return;
      if (e.key === "ArrowRight") void decide(true);
      if (e.key === "ArrowLeft") void decide(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [decide, editing]);

  const closeEditor = useCallback(() => setEditing(false), []);

  if (!current || !draft) {
    const reviewed = done.kept + done.discarded;
    return (
      <Stage className="flex min-h-[380px] flex-col items-center justify-center gap-5 px-6 py-14 text-center" label={<HudLabel>Queue empty</HudLabel>}>
        <span className="grid size-14 place-items-center rounded-full border border-line-strong text-ink">
          <CheckIcon size={26} />
        </span>
        <div>
          <h2 className="display text-heading text-ink">Nothing is waiting for review.</h2>
          <p className="mt-2 text-small text-ink-2">
            {reviewed === 0
              ? "New pieces you add appear here first."
              : `${done.kept} kept${done.discarded ? `, ${done.discarded} discarded` : ""}. Your wardrobe is up to date.`}
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-3">
          <Button onClick={finish}>{next ? "Continue" : "See wardrobe"}</Button>
          <Button variant="secondary" href="/add">
            Add more
          </Button>
        </div>
      </Stage>
    );
  }

  const position = done.kept + done.discarded + 1;
  const keepTo = target === "owned" ? "Wardrobe" : "Wishlist";

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (
      busy ||
      e.button !== 0 ||
      (e.target as HTMLElement).closest("button,input,select,a")
    )
      return;
    const s = sp.current;
    if (!s) return;
    s.stop(); // grab it mid-flight: start from where it is now
    const tracker = velocityTracker();
    tracker.add(e.clientX);
    drag.current = { grab: e.clientX - s.value, tracker, id: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    d.tracker.add(e.clientX);
    sp.current?.set(e.clientX - d.grab);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    const s = sp.current;
    if (!d || !s) return;
    const x = e.clientX - d.grab;
    const v = d.tracker.get();
    const landing = x + project(v, 0.99);
    if (landing > SWIPE_AT) void decide(true, v);
    else if (landing < -SWIPE_AT) void decide(false, v);
    else s.to(0, { velocity: v, config: SPRINGS.sheet });
  };
  const onPointerCancel = () => {
    drag.current = null;
    sp.current?.to(0, { config: SPRINGS.ui });
  };

  const waiting = queue.slice(1, 13);
  const name = draft.name || "Untitled piece";
  const src = imageUrl(current.cutoutImage) ?? imageUrl(current.originalImage) ?? undefined;
  const pad2 = (n: number) => String(n).padStart(2, "0");

  return (
    <section className="flex flex-col gap-8 md:grid md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:items-start md:gap-x-12">
      {/* The piece at the front, floating on the stage. Drag it off either side. */}
      <div className="-mx-4 md:sticky md:top-20 md:mx-0">
        <Stage
          flush
          className="h-[min(46dvh,420px)] touch-pan-y md:h-[min(68dvh,640px)] md:rounded-stage"
          label={<HudLabel>{`Piece ${pad2(position)} of ${pad2(total)}`}</HudLabel>}
          meta={current.aiConfidence != null ? <MetaBlock lines={[["tags", current.aiConfidence < 0.6 ? "check" : "ai"], ["sure", `${Math.round(current.aiConfidence * 100)}%`]]} /> : undefined}
          metaHideOnPhone
        >
          <div className="absolute inset-0 grid place-items-center px-10 pb-[6%] pt-[12%]">
            <div
              key={current.id}
              ref={card}
              role="group"
              aria-label={name}
              aria-roledescription="Swipe to keep or discard"
              className="relative w-[min(56vw,300px)] cursor-grab select-none will-change-transform [transform-origin:50%_90%] active:cursor-grabbing md:w-[min(30vw,420px)]"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerCancel}
            >
              {src ? (
                <FloatingProduct src={src} alt={name} lift={8} imgClassName={cn("pointer-events-none", !current.cutoutImage && "rounded-panel object-cover")} />
              ) : (
                <FloatingProduct lift={8}>
                  <span aria-hidden className="mx-auto block size-3/4 rounded-panel" style={{ background: draft.colors[0]?.hex ?? "var(--surface-2)" }} />
                </FloatingProduct>
              )}
            </div>
          </div>
          {/* Where it is going, while it is dragged. A word, never colour alone. */}
          <span
            aria-hidden={!hint}
            className={cn(
              "hud pointer-events-none absolute bottom-6 z-[3] rounded-pin border bg-surface px-3 py-1.5 !text-[13px] transition-opacity duration-[var(--dur-quick)]",
              hint ? "opacity-100" : "opacity-0",
              hint === "discard" ? "right-6 border-danger !text-danger" : "left-6 border-ink !text-ink",
            )}
          >
            {hint === "discard" ? "← Discard" : `${keepTo} →`}
          </span>
        </Stage>
      </div>

      <div className="flex min-w-0 flex-col gap-6 md:pt-2">
        <header className="flex flex-col gap-3">
          <p className="hud">
            {GROUP_LABELS[draft.categoryGroup]}, {draft.category}
          </p>
          <GhostTitle as="h2" ghost={draft.category}>
            {name}
          </GhostTitle>
          {(draft.brand || draft.price != null) && (
            <p className="flex flex-wrap items-baseline gap-x-4 text-body text-ink-2">
              {draft.brand && <span>{draft.brand}</span>}
              {draft.price != null && <span className="mono text-ink">{`${draft.currency ?? ""} ${draft.price}`.trim()}</span>}
            </p>
          )}
          {current.aiConfidence != null && current.aiConfidence < 0.6 && <p className="text-small text-warn">Check the tags: the AI was not sure about this one.</p>}
        </header>

        {(draft.colors.length > 0 || draft.occasions.length > 0) && (
          <div className="flex flex-wrap gap-1.5">
            {draft.colors.map((c, i) => (
              <Chip key={i} static size="sm" swatch={c.hex}>
                {c.name}
              </Chip>
            ))}
            {draft.occasions.slice(0, 3).map((o) => (
              <Chip key={o} static size="sm">
                {o}
              </Chip>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-end justify-between gap-3 border-t border-line pt-5">
          <div className="flex flex-col gap-1.5">
            <span className="hud text-ink-2">Save to</span>
            <Segmented
              label="Save to"
              value={target}
              onChange={(t) => setTargets((s) => ({ ...s, [current.id]: t }))}
              options={[
                ["owned", "Wardrobe"],
                ["wishlist", "Wishlist"],
              ]}
            />
          </div>
          <Button variant="ghost" size="sm" icon={<EditIcon size={18} />} onClick={() => setEditing(true)}>
            Edit tags
          </Button>
        </div>

        {error && (
          <p role="alert" className="text-small text-danger">
            {error}
          </p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Button variant="secondary" size="lg" disabled={busy} icon={<CloseIcon size={20} />} onClick={() => decide(false)}>
            Discard
          </Button>
          <Button size="lg" disabled={busy} icon={<CheckIcon size={20} />} onClick={() => decide(true)}>
            Keep
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-small text-ink-3">Drag the piece right to keep it, left to discard it. Arrow keys work too.</p>
          <Button variant="ghost" size="sm" onClick={finish}>
            Finish later
          </Button>
        </div>

        {waiting.length > 0 && (
          <section aria-labelledby="queue-rest" className="border-t border-line pt-5">
            <h3 id="queue-rest" className="flex items-baseline gap-2">
              <span className="text-body font-semibold text-ink">Next up</span>
              <span className="mono text-small text-ink-3">{pad2(queue.length - 1)}</span>
            </h3>
            <HangerRail
              className="mt-4"
              label="Waiting for review"
              itemWidth={104}
              height={110}
              items={waiting.map((p) => ({ id: p.id, name: p.name || p.category, src: imageUrl(p.cutoutImage) ?? imageUrl(p.originalImage) ?? undefined, swatch: p.colors[0]?.hex }))}
            />
          </section>
        )}

        <div className="flex flex-col gap-4 border-t border-line pt-5">
          <PhotoTools item={current} onItem={replaceItem} />
          {!matchSkipped[current.id] && (
            <ProductMatch key={current.id} item={current} auto onItem={replaceItem} onSkip={() => setMatchSkipped((m) => ({ ...m, [current.id]: true }))} />
          )}
        </div>
      </div>

      <Sheet
        open={editing}
        onClose={closeEditor}
        title="Edit tags"
        side="right"
      >
        <ItemEditor
          draft={draft}
          onChange={(patch) =>
            setDrafts((s) => ({ ...s, [current.id]: { ...draft, ...patch } }))
          }
        />
        <div className="sticky -bottom-6 -mx-5 -mb-6 mt-6 border-t border-line bg-surface px-5 pb-6 pt-4 md:-mx-6 md:px-6">
          <Button block onClick={closeEditor}>
            Done
          </Button>
        </div>
      </Sheet>
    </section>
  );
}
