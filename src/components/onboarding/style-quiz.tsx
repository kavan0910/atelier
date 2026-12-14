"use client";
/* eslint-disable @next/next/no-img-element -- small static SVG illustrations */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { quizLooksFor, type QuizAnswer, type QuizLook } from "@/lib/auth/style-quiz";
import { useIndianWear } from "@/lib/wardrobe/use-indian-wear";
import { SPRINGS, project, spring, velocityTracker, type Spring } from "@/components/room/spring";
import { ThumbsDownIcon, ThumbsUpIcon } from "@/components/room/icons";
import { useReducedMotion } from "@/components/shell/motion-prefs";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { CropCorners, HudLabel } from "@/components/studio";
import { submitQuiz } from "@/components/me/api";

const THRESHOLD = 90; // px past which a release counts as an answer
const SLOP = 8; // px before a drag commits to horizontal

/**
 * Like/dislike quiz over the sample looks. Swipe, tap the buttons, or use the left and right arrow keys.
 * The card is glued to the finger (1:1, keeps the grab offset); on release the flick's momentum is projected,
 * and the card either flies off with the finger's velocity or springs back. Interruptible: grab it mid-flight.
 * The card only translates inside an overflow-x clipped stage, so a swipe never widens or zooms the page.
 */
export function StyleQuiz({ onDone }: { onDone: (taste: string) => void }) {
  const [answers, setAnswers] = useState<QuizAnswer[]>([]);
  const [x, setX] = useState(0);
  const [y, setY] = useState(0);
  const [flying, setFlying] = useState<null | "left" | "right">(null);
  const [saving, setSaving] = useState(false);
  const [taste, setTaste] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reduced = useReducedMotion();
  const grab = useRef<{ id: number; x0: number; y0: number; dx: number; dy: number; dir: "h" | "v" | null } | null>(null);
  const vel = useRef(velocityTracker());
  const sx = useRef<Spring | null>(null);
  const sy = useRef<Spring | null>(null);
  // Western looks by default; Indian and fusion looks only with "Include Indian wear" (loaded long before the
  // quiz step is reached).
  const indianWear = useIndianWear().on;
  const QUIZ_LOOKS: QuizLook[] = useMemo(() => quizLooksFor(indianWear), [indianWear]);
  const index = answers.length;
  const look = QUIZ_LOOKS[index];
  const finished = index >= QUIZ_LOOKS.length;

  useEffect(() => {
    sx.current = spring(0, SPRINGS.ui, setX);
    sy.current = spring(0, SPRINGS.ui, setY);
    return () => {
      sx.current?.stop();
      sy.current?.stop();
    };
  }, []);

  const finish = useCallback(
    async (all: QuizAnswer[]) => {
      if (all.length === 0) return onDone("");
      setSaving(true);
      setError(null);
      try {
        const r = await submitQuiz(all);
        setTaste(r.tasteProfile);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't save your answers");
      } finally {
        setSaving(false);
      }
    },
    [onDone],
  );

  const commit = useCallback(
    (liked: boolean) => {
      if (!look) return;
      const next = [...answers, { lookId: look.id, liked }];
      sx.current?.set(0);
      sy.current?.set(0);
      setFlying(null);
      setAnswers(next);
      if (next.length >= QUIZ_LOOKS.length) void finish(next);
    },
    [answers, look, finish, QUIZ_LOOKS.length],
  );

  /** Answer: the card leaves in the answer's direction, carrying `velocity` (px/s) from a flick if there was one. */
  const decide = useCallback(
    (liked: boolean, velocity = 0) => {
      if (!look || flying) return;
      setFlying(liked ? "right" : "left");
      if (reduced || !sx.current) {
        commit(liked);
        return;
      }
      const off = (liked ? 1 : -1) * Math.max(window.innerWidth, 640);
      const v = liked ? Math.max(velocity, 1400) : Math.min(velocity, -1400);
      sx.current.to(off, { velocity: v, config: { damping: 1, response: 0.32 } });
      // By 280ms the card is past the edge of the stage; the next card takes its place.
      window.setTimeout(() => commit(liked), 280);
    },
    [look, flying, reduced, commit],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") decide(true);
      if (e.key === "ArrowLeft") decide(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [decide]);

  if (taste !== null || saving || error) {
    return (
      <div className="mx-auto max-w-xl text-center" aria-live="polite">
        <HudLabel as="p">Your starting point</HudLabel>
        {saving ? (
          <p className="mt-6 text-subheading text-ink">Writing your taste profile</p>
        ) : error ? (
          <>
            <p role="alert" className="mt-6 text-danger">
              {error}
            </p>
            <Button className="mt-6" onClick={() => void finish(answers)}>
              Try again
            </Button>
          </>
        ) : (
          <>
            <blockquote className="mt-6 text-[1.5rem] leading-snug text-ink md:text-[1.875rem]">{taste}</blockquote>
            <p className="mt-4 text-small text-ink-3">Your stylist updates this each time you react to a look.</p>
            <Button size="lg" className="mt-8" onClick={() => onDone(taste ?? "")}>
              Continue
            </Button>
          </>
        )}
      </div>
    );
  }

  const rot = Math.round((x / 18) * 100) / 100;
  const hint = flying ?? (x > THRESHOLD / 2 ? "right" : x < -THRESHOLD / 2 ? "left" : null);
  const lean = Math.min(1, Math.abs(x) / THRESHOLD);

  return (
    <div className="mx-auto flex max-w-sm flex-col items-center">
      <div className="mb-4 flex w-full items-center justify-between gap-4">
        <span className="mono text-[13px] text-ink">
          Look {Math.min(index + 1, QUIZ_LOOKS.length)} / {QUIZ_LOOKS.length}
        </span>
        <div className="flex gap-1" aria-hidden>
          {QUIZ_LOOKS.map((l, i) => (
            <span
              key={l.id}
              className={cn("h-2 w-1.5 transition-colors duration-[var(--dur-quick)]", i < index ? (answers[i]?.liked ? "bg-ink" : "bg-ink-3/50") : i === index ? "bg-ink-2" : "bg-line-strong")}
            />
          ))}
        </div>
      </div>

      <div className="relative aspect-[3/4] w-[min(100%,max(15rem,calc((100dvh-26rem)*0.75)))] select-none">
        {QUIZ_LOOKS[index + 1] && (
          <img
            src={QUIZ_LOOKS[index + 1].image}
            alt=""
            className="studio-stage absolute inset-0 size-full rounded-panel object-cover"
            style={{ transform: `scale(${0.94 + 0.06 * lean})`, opacity: 0.45 + 0.4 * lean }}
            draggable={false}
          />
        )}
        {look && (
          <div
            role="group"
            aria-roledescription="swipe card"
            aria-label={`${look.title}: ${look.caption}`}
            className="studio-stage absolute inset-0 cursor-grab touch-none overflow-hidden rounded-panel shadow-2 will-change-transform active:cursor-grabbing"
            style={{ transform: `translate(${Math.round(x)}px, ${Math.round(y * 0.3)}px) rotate(${rot}deg)` }}
            onPointerDown={(e) => {
              if (flying) return;
              (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
              // Grab from wherever the card is right now (it may still be springing back).
              const cx = sx.current?.value ?? 0;
              const cy = sy.current?.value ?? 0;
              sx.current?.set(cx);
              sy.current?.set(cy);
              grab.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: cx, dy: cy, dir: null };
              vel.current.reset();
              vel.current.add(e.clientX);
            }}
            onPointerMove={(e) => {
              const g = grab.current;
              if (!g || g.id !== e.pointerId) return;
              const mx = e.clientX - g.x0;
              const my = e.clientY - g.y0;
              if (!g.dir && Math.hypot(mx, my) > SLOP) g.dir = Math.abs(mx) >= Math.abs(my) ? "h" : "v";
              vel.current.add(e.clientX);
              sx.current?.set(g.dx + mx);
              sy.current?.set(g.dy + my);
            }}
            onPointerUp={(e) => {
              const g = grab.current;
              if (!g || g.id !== e.pointerId) return;
              grab.current = null;
              const v = vel.current.get();
              const now = sx.current?.value ?? 0;
              const projected = now + project(v, 0.99);
              if (projected > THRESHOLD && now > 0) decide(true, v);
              else if (projected < -THRESHOLD && now < 0) decide(false, v);
              else {
                sx.current?.to(0, { velocity: v, config: SPRINGS.sheet });
                sy.current?.to(0, { config: SPRINGS.ui });
              }
            }}
            onPointerCancel={() => {
              grab.current = null;
              sx.current?.to(0, { config: SPRINGS.ui });
              sy.current?.to(0, { config: SPRINGS.ui });
            }}
          >
            <img src={look.image} alt="" className="size-full object-cover" draggable={false} />
            <CropCorners inset={10} size={12} />
            <span className="mono absolute top-4 right-4 z-[2] text-[11px] text-ink-3">{String(index + 1).padStart(2, "0")}</span>
            <div className="absolute inset-x-0 bottom-0 z-[2] border-t border-line bg-surface px-4 py-3">
              <p className="display text-subheading text-ink">{look.title}</p>
              <p className="mt-0.5 text-small text-ink-2">{look.caption}</p>
            </div>
            <span
              aria-hidden
              className="hud absolute top-[40%] left-5 z-[2] rounded-pin bg-primary px-2.5 py-1.5 !text-on-primary"
              style={{ opacity: hint === "right" ? 1 : x > 0 ? lean * 0.8 : 0 }}
            >
              Love it
            </span>
            <span
              aria-hidden
              className="hud absolute top-[40%] right-5 z-[2] rounded-pin border border-ink bg-surface px-2.5 py-1.5 !text-ink"
              style={{ opacity: hint === "left" ? 1 : x < 0 ? lean * 0.8 : 0 }}
            >
              Not for me
            </span>
          </div>
        )}
      </div>

      <div className="mt-5 flex items-center gap-8">
        <button
          type="button"
          onClick={() => decide(false)}
          aria-label="Not for me"
          className="grid size-16 place-items-center rounded-control border border-control bg-surface text-ink transition-[transform,background-color,border-color] duration-[var(--dur-press)] ease-[var(--ease)] hover:border-ink active:scale-95"
        >
          <ThumbsDownIcon size={24} />
        </button>
        <button
          type="button"
          onClick={() => decide(true)}
          aria-label="Love it"
          className="grid size-16 place-items-center rounded-control bg-primary text-on-primary transition-[transform,background-color] duration-[var(--dur-press)] ease-[var(--ease)] hover:bg-primary-hover active:scale-95"
        >
          <ThumbsUpIcon size={24} />
        </button>
      </div>
      <p className="mt-3 text-[13px] text-ink-3">Swipe, tap, or use the arrow keys</p>
      {index >= 6 && !finished && (
        <button
          type="button"
          className="mt-3 inline-flex min-h-11 items-center px-2 text-small text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink"
          onClick={() => void finish(answers)}
        >
          Finish with {index} answers
        </button>
      )}
    </div>
  );
}
