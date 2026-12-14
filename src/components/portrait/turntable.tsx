"use client";
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import { ChevronIcon, PlusIcon } from "@/components/room/icons";
import { SPRINGS, rubberband, spring, velocityTracker, type Spring, type SpringConfig } from "@/components/room/spring";
import { useCoarsePointer, useReducedMotion } from "@/components/shell/motion-prefs";
import { cn } from "@/components/ui/cn";
import { ANGLES, ANGLE_LABEL, type Angle } from "@/lib/portrait/angles";
import type { Frames } from "./api";
import { blendAt, mod, restingFrame } from "./turn";
import {
  IDENTITY,
  ZOOMED,
  doubleTapView,
  flingView,
  maxZoomFor,
  pinchOf,
  pinchView,
  rubberPan,
  rubberScale,
  settleView,
  stepView,
  wheelFactor,
  zoomAbout,
  type View,
} from "./zoom";

const N = ANGLES.length;
/** Drag distance for one angle, as a share of the mirror's width. */
const PX_PER_FRAME = 0.42;
/** Finger travel before a press becomes a turn, a pan or a pull (lets vertical page scrolls through). */
const SLOP = 6;
/** Sideways drift of the two frames during a crossfade (% of width): reads as the body turning, not a dissolve. */
const DRIFT = 3.5;
/** Two taps within this long and this close are a double tap. */
const DOUBLE_TAP_MS = 320;
const DOUBLE_TAP_PX = 28;
/** Idle parallax at 1x: how far the picture leans towards the pointer (% of size) and how much it grows to cover. */
const PARALLAX = { x: 1.1, y: 0.8, grow: 0.025 };
/** Autoplay: each angle springs in slowly, then holds a beat. */
const PLAY_SPRING: SpringConfig = { damping: 1, response: 0.7 };
const PLAY_HOLD_MS = 260;
/** Pan momentum: a softer spring so a flick decelerates into place instead of snapping. */
const PAN_SPRING: SpringConfig = { damping: 1, response: 0.7 };

export type TurntableHandle = {
  /** Turn to an angle the short way round. `instant` jumps (used when the full-screen view closes). */
  turnTo: (angle: Angle, opts?: { instant?: boolean }) => void;
};

export type DismissDrag = {
  /** The pull-down distance, already rubber-banded upward. */
  move: (dy: number) => void;
  /** Released: distance and velocity (px/s). The dialog decides whether to close. */
  end: (dy: number, vy: number) => void;
};

export type TurntableProps = {
  frames: Frames;
  /** Angles queued or rendering. Resting on one of these shows the "Turning" plaque. */
  pending: readonly Angle[];
  /** Called when the turn comes to rest on an angle (after a drag, a key, an arrow or an autoplay). */
  onRest?: (angle: Angle) => void;
  /** Called when a zoom settles: the angle on screen, the zoom level and the most this frame can take. */
  onZoom?: (angle: Angle, level: number, max: number) => void;
  /** Angles whose sharper (2K) frame is on its way. Resting on one shows a quiet "Sharpening" note. */
  sharpening?: readonly Angle[];
  /** Changing it snaps back to the front (a different look). */
  resetKey?: string;
  /** What the person is wearing, for screen readers: "You, look 1, Safe". */
  label: string;
  className?: string;
  /** "inline" sits in a page (vertical drags scroll the page); "full" is the full-screen fitting mode. */
  variant?: "inline" | "full";
  /** Shows the full-screen button. */
  onExpand?: () => void;
  /** Angle to start on (default front). */
  startAngle?: Angle;
  /** Full screen: pulling down at 1x drags the dialog. */
  dismiss?: DismissDrag;
  handleRef?: Ref<TurntableHandle>;
};

type Pt = { x: number; y: number };
type Gesture =
  | { kind: "idle" }
  | { kind: "pending"; id: number; x0: number; y0: number }
  | { kind: "turn"; id: number; x0: number; p0: number }
  | { kind: "pan"; id: number; x0: number; y0: number; v0: View }
  | { kind: "pull"; id: number; y0: number }
  | { kind: "pinch"; m0: { x: number; y: number; d: number }; v0: View; f: Pt }
  /** A pinch lost a finger: the rest of this touch does nothing until every finger lifts. */
  | { kind: "done" };

/**
 * The turn: six photos of you from six angles, stacked. Drag sideways and the stack scrubs through the turn order
 * 1:1 with the finger; adjacent frames crossfade (with a slight drift) by drag progress so it reads as turning.
 * Release projects the flick and springs to the nearest angle, carrying the finger's velocity. Arrow buttons and
 * the ←/→ keys do the same one step at a time. Reduced motion: frames swap instantly, nothing drifts.
 * A missing angle shows the nearest rendered one, dimmed, until its render arrives.
 *
 * Zoom: pinch (about the midpoint), ctrl+wheel or a trackpad pinch, double tap (2.5x at that point and back), the
 * + / − buttons and keys, 0 to reset. 1x to 4x (less when the render can't hold it), rubber-banded past the limits.
 * Zoomed in, a drag pans with momentum and edge resistance; the arrows still turn and keep the zoom, so the same
 * detail can be compared from another angle. "Turn around" plays every rendered angle once. At 1x a mouse makes
 * the picture lean slightly towards it.
 */
export function Turntable({
  frames,
  pending,
  onRest,
  onZoom,
  sharpening = [],
  resetKey,
  label,
  className,
  variant = "inline",
  onExpand,
  startAngle = "front",
  dismiss,
  handleRef,
}: TurntableProps) {
  const full = variant === "full";
  const reduced = useReducedMotion();
  const coarse = useCoarsePointer();
  const surface = useRef<HTMLDivElement>(null);
  const stack = useRef<HTMLDivElement>(null);
  const zoomEl = useRef<HTMLDivElement>(null);
  const parEl = useRef<HTMLDivElement>(null);
  const imgs = useRef<(HTMLImageElement | null)[]>([]);
  const s = useRef<Spring | null>(null);
  const start = useRef(ANGLES.indexOf(startAngle));
  const target = useRef(start.current);
  const [rest, setRest] = useState(start.current);
  // A frame counts as present only once its image has decoded, so a new render never flashes in half-loaded.
  const [loaded, setLoaded] = useState<Partial<Record<Angle, string>>>({});
  const present = useMemo(() => ANGLES.map((a) => Boolean(frames[a] && loaded[a] === frames[a])), [frames, loaded]);
  // The spring's frame callback reads these without re-subscribing.
  const has = useRef<boolean[]>(present);
  const reducedRef = useRef(reduced);
  const onRestRef = useRef(onRest);
  const onZoomRef = useRef(onZoom);
  const dismissRef = useRef(dismiss);
  const parallaxOn = useRef(false);
  useLayoutEffect(() => {
    has.current = present;
    reducedRef.current = reduced;
    onRestRef.current = onRest;
    onZoomRef.current = onZoom;
    dismissRef.current = dismiss;
    parallaxOn.current = !reduced && !coarse;
  });

  // ── zoom state: three springs (scale, x, y) and the parallax lean (amount, x, y) ──
  const zs = useRef<Spring | null>(null);
  const zx = useRef<Spring | null>(null);
  const zy = useRef<Spring | null>(null);
  const ph = useRef<Spring | null>(null);
  const px = useRef<Spring | null>(null);
  const py = useRef<Spring | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [maxZoom, setMaxZoom] = useState(4);
  const zoomedRef = useRef(false);
  const [playing, setPlaying] = useState(false);
  const play = useRef<{ on: boolean; timer: number }>({ on: false, timer: 0 });

  const view = (): View => ({ s: zs.current?.value ?? 1, x: zx.current?.value ?? 0, y: zy.current?.value ?? 0 });

  const apply = useCallback((p: number) => {
    const b = blendAt(p, has.current);
    const instant = reducedRef.current;
    const t = b ? (instant ? (b.t < 0.5 ? 0 : 1) : b.t) : 0;
    imgs.current.forEach((img, i) => {
      if (!img || !b) return;
      const isUnder = i === b.under && !(instant && t === 1 && b.over !== b.under);
      const isOver = i === b.over && b.over !== b.under;
      let opacity = 0;
      let x = 0;
      if (isOver) {
        opacity = t;
        x = instant ? 0 : (1 - t) * DRIFT;
      } else if (isUnder) {
        opacity = 1;
        x = instant ? 0 : -t * DRIFT;
      }
      img.style.opacity = String(opacity);
      img.style.zIndex = isOver ? "2" : isUnder ? "1" : "0";
      img.style.transform = x ? `translate3d(${x}%,0,0)` : "";
    });
    if (stack.current) stack.current.style.filter = b && b.missing > 0.01 ? `brightness(${(1 - 0.5 * Math.min(1, b.missing)).toFixed(3)})` : "";
  }, []);

  const applyZoom = useCallback(() => {
    const el = zoomEl.current;
    if (!el) return;
    const v = { s: zs.current?.value ?? 1, x: zx.current?.value ?? 0, y: zy.current?.value ?? 0 };
    el.style.transform = v.s === 1 && v.x === 0 && v.y === 0 ? "" : `translate3d(${v.x}px,${v.y}px,0) scale(${v.s})`;
    const z = v.s > ZOOMED;
    if (z !== zoomedRef.current) {
      zoomedRef.current = z;
      setZoomed(z);
    }
  }, []);

  const applyParallax = useCallback(() => {
    const el = parEl.current;
    if (!el) return;
    const h = ph.current?.value ?? 0;
    if (Math.abs(h) < 0.001) {
      el.style.transform = "";
      return;
    }
    const x = -(px.current?.value ?? 0) * PARALLAX.x * h;
    const y = -(py.current?.value ?? 0) * PARALLAX.y * h;
    el.style.transform = `translate3d(${x.toFixed(3)}%,${y.toFixed(3)}%,0) scale(${(1 + PARALLAX.grow * h).toFixed(4)})`;
  }, []);

  const settle = useCallback(() => {
    const p = s.current?.value ?? 0;
    const idx = mod(Math.round(p), N);
    setRest(idx);
    onRestRef.current?.(ANGLES[idx]);
  }, []);

  useEffect(() => {
    s.current = spring(start.current, SPRINGS.ui, apply);
    zs.current = spring(1, SPRINGS.ui, applyZoom);
    zx.current = spring(0, SPRINGS.ui, applyZoom);
    zy.current = spring(0, SPRINGS.ui, applyZoom);
    ph.current = spring(0, { damping: 1, response: 0.5 }, applyParallax);
    px.current = spring(0, { damping: 1, response: 0.6 }, applyParallax);
    py.current = spring(0, { damping: 1, response: 0.6 }, applyParallax);
    apply(start.current);
    const p = play.current;
    return () => {
      [s, zs, zx, zy, ph, px, py].forEach((r) => r.current?.stop());
      window.clearTimeout(p.timer);
    };
  }, [apply, applyZoom, applyParallax]);

  // New frames (or a frame finished loading): redraw at the current position.
  useLayoutEffect(() => {
    apply(s.current?.value ?? 0);
  }, [present, apply, reduced]);

  // ── zoom helpers ──
  const size = () => {
    const r = surface.current?.getBoundingClientRect();
    return { w: r?.width || 300, h: r?.height || 400 };
  };
  /** Pointer position relative to the mirror's centre. */
  const local = (clientX: number, clientY: number): Pt => {
    const r = surface.current?.getBoundingClientRect();
    if (!r) return { x: 0, y: 0 };
    return { x: clientX - r.left - r.width / 2, y: clientY - r.top - r.height / 2 };
  };
  /** The cap for the frame on screen: renders are 1K, so a large mirror can't go to 4x without turning to mush. */
  const cap = useCallback(() => {
    const w = surface.current?.getBoundingClientRect().width || 300;
    const img = imgs.current[mod(Math.round(s.current?.value ?? 0), N)] ?? imgs.current.find((i) => i?.naturalWidth);
    if (!img) return 4;
    return maxZoomFor(img.naturalWidth, w, /\.svg(\?|$)/i.test(img.currentSrc || img.src));
  }, []);
  const willChange = (on: boolean) => {
    // Promote only while moving: a promoted layer keeps its 1x raster and turns soft when zoomed.
    if (zoomEl.current) zoomEl.current.style.willChange = on ? "transform" : "";
  };
  const setView = (v: View) => {
    willChange(true);
    zs.current?.set(v.s);
    zx.current?.set(v.x);
    zy.current?.set(v.y);
    if (v.s > ZOOMED) ph.current?.to(0);
  };
  const zoomSettled = () => {
    willChange(false);
    const level = Math.round((zs.current?.value ?? 1) * 10) / 10;
    setZoomLevel(level);
    if (level > 1) onZoomRef.current?.(ANGLES[mod(Math.round(s.current?.value ?? 0), N)], level, cap());
  };
  const animateView = (v: View, opts: { vx?: number; vy?: number; config?: SpringConfig } = {}) => {
    if (reducedRef.current) {
      setView(v);
      zoomSettled();
      return;
    }
    willChange(true);
    const config = opts.config ?? SPRINGS.ui;
    let left = 3;
    const done = () => --left === 0 && zoomSettled();
    zs.current?.to(v.s, { config: SPRINGS.ui, velocity: 0, onRest: done });
    zx.current?.to(v.x, { config, velocity: opts.vx ?? 0, onRest: done });
    zy.current?.to(v.y, { config, velocity: opts.vy ?? 0, onRest: done });
    if (v.s > ZOOMED) ph.current?.to(0);
  };
  const stopView = () => {
    for (const r of [zs, zx, zy]) r.current?.set(r.current.value);
  };
  const zoomStep = (dir: 1 | -1) => {
    stopPlay();
    const m = cap();
    setMaxZoom(m);
    animateView(stepView(view(), dir, size(), m));
  };
  const zoomReset = () => {
    stopPlay();
    animateView(IDENTITY);
  };

  // A different look: face front again, whole picture.
  const lastReset = useRef(resetKey);
  useEffect(() => {
    if (lastReset.current === resetKey || !s.current) return;
    lastReset.current = resetKey;
    target.current = 0;
    s.current.set(0);
    for (const r of [zs, zx, zy]) r.current?.set(r === zs ? 1 : 0);
    setRest(0);
  }, [resetKey]);

  // ── turning ──
  const goTo = (t: number, config: SpringConfig = SPRINGS.ui, onDone: () => void = settle) => {
    const sp = s.current;
    if (!sp) return;
    target.current = t;
    if (reducedRef.current) {
      sp.set(t);
      onDone();
    } else sp.to(t, { config, onRest: onDone });
  };
  /** One angle along. Repeated presses stack on the pending target, so three quick presses turn three angles. */
  const step = (d: number) => {
    stopPlay();
    goTo(target.current + d);
  };
  const turnTo = (angle: Angle, opts?: { instant?: boolean }) => {
    stopPlay();
    const sp = s.current;
    if (!sp) return;
    const from = Math.round(target.current);
    const d = mod(ANGLES.indexOf(angle) - mod(from, N) + N / 2, N) - N / 2;
    if (opts?.instant) {
      target.current = from + d;
      sp.set(target.current);
      settle();
    } else goTo(from + d);
  };
  useImperativeHandle(handleRef, () => ({ turnTo }));

  // ── autoplay: once round through the rendered angles ──
  function stopPlay() {
    const p = play.current;
    if (!p.on) return;
    p.on = false;
    window.clearTimeout(p.timer);
    setPlaying(false);
    // Let the angle in flight finish turning, then rest there.
    const sp = s.current;
    if (sp) sp.to(target.current, { config: SPRINGS.ui, onRest: settle });
  }
  const turnAround = () => {
    if (play.current.on) return stopPlay();
    if (reducedRef.current) return step(1); // no autoplay with reduced motion: one angle per press
    const from = Math.round(target.current);
    const seq: number[] = [];
    for (let k = 1; k <= N; k++) if (has.current[mod(from + k, N)]) seq.push(from + k);
    if (seq.length < 2) return step(1);
    const p = play.current;
    p.on = true;
    setPlaying(true);
    const next = (i: number) => {
      if (!p.on) return;
      if (i >= seq.length) {
        p.on = false;
        setPlaying(false);
        settle();
        return;
      }
      goTo(seq[i], PLAY_SPRING, () => {
        setRest(mod(seq[i], N));
        p.timer = window.setTimeout(() => next(i + 1), PLAY_HOLD_MS);
      });
    };
    next(0);
  };

  // ── pointers: turn, pan, pinch, pull to dismiss, double tap ──
  const pointers = useRef(new Map<number, Pt>());
  const g = useRef<Gesture>({ kind: "idle" });
  const vx = useRef(velocityTracker());
  const vy = useRef(velocityTracker());
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);

  const beginPinch = () => {
    const [a, b] = [...pointers.current.values()];
    const m = pinchOf(a, b);
    stopView();
    setMaxZoom(cap());
    g.current = { kind: "pinch", m0: { x: m.mx, y: m.my, d: m.d }, v0: view(), f: { x: m.mx, y: m.my } };
  };

  const endPinch = (f: Pt) => {
    const m = cap();
    animateView(settleView(view(), size(), m, f.x, f.y));
  };

  const releaseTurn = (p0: number, cancelled: boolean) => {
    const sp = s.current;
    if (!sp) return;
    const ppf = size().w * PX_PER_FRAME;
    const v = cancelled ? 0 : -vx.current.get() / ppf; // frames per second
    target.current = cancelled ? Math.round(sp.value) : restingFrame(sp.value, v, ppf, p0);
    if (reducedRef.current) {
      sp.set(target.current);
      settle();
      return;
    }
    sp.to(target.current, { velocity: v, config: Math.abs(v) > 1.5 ? { damping: 0.85, response: 0.42 } : SPRINGS.ui, onRest: settle });
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    stopPlay();
    const p = local(e.clientX, e.clientY);
    pointers.current.set(e.pointerId, p);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* the pointer may already be gone */
    }
    if (pointers.current.size === 2) {
      const cur = g.current;
      if (cur.kind === "turn") releaseTurn(cur.p0, true);
      if (cur.kind === "pull") dismissRef.current?.end(0, 0);
      beginPinch();
      return;
    }
    if (pointers.current.size > 2 || g.current.kind === "done") return;
    // Grab mid-flight: everything stops where it is.
    stopView();
    g.current = { kind: "pending", id: e.pointerId, x0: p.x, y0: p.y };
    vx.current.reset();
    vy.current.reset();
    vx.current.add(p.x);
    vy.current.add(p.y);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = local(e.clientX, e.clientY);
    // Idle lean towards a mouse at 1x.
    if (e.pointerType === "mouse" && g.current.kind === "idle" && parallaxOn.current && !zoomedRef.current) {
      const { w, h } = size();
      px.current?.to(Math.max(-1, Math.min(1, p.x / (w / 2))));
      py.current?.to(Math.max(-1, Math.min(1, p.y / (h / 2))));
      ph.current?.to(1);
    }
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, p);
    const cur = g.current;
    if (cur.kind === "pinch") {
      if (pointers.current.size < 2) return;
      const [a, b] = [...pointers.current.values()];
      const m = pinchOf(a, b);
      cur.f = { x: m.mx, y: m.my };
      setView(pinchView(cur.v0, cur.m0, { x: m.mx, y: m.my, d: m.d }, size(), maxZoom));
      return;
    }
    if (!("id" in cur) || cur.id !== e.pointerId) return;
    vx.current.add(p.x);
    vy.current.add(p.y);
    const sp = s.current;
    if (!sp) return;
    if (cur.kind === "pending") {
      const dx = p.x - cur.x0;
      const dy = p.y - cur.y0;
      if (Math.hypot(dx, dy) < SLOP) return;
      // Start tracking from here so nothing jumps by the slop.
      if (zoomedRef.current) {
        setMaxZoom(cap());
        g.current = { kind: "pan", id: cur.id, x0: p.x, y0: p.y, v0: view() };
      } else if (Math.abs(dx) >= Math.abs(dy)) {
        sp.set(sp.value); // grab mid-flight: stop where it is
        target.current = Math.round(sp.value);
        ph.current?.to(0);
        g.current = { kind: "turn", id: cur.id, x0: p.x, p0: sp.value };
      } else if (full && dismissRef.current && dy > 0) {
        g.current = { kind: "pull", id: cur.id, y0: p.y };
      } else {
        // A page scroll (inline), or an upward drag in full screen: not ours.
        pointers.current.delete(e.pointerId);
        g.current = { kind: "idle" };
      }
      return;
    }
    if (cur.kind === "turn") sp.set(cur.p0 - (p.x - cur.x0) / (size().w * PX_PER_FRAME));
    else if (cur.kind === "pan") setView(rubberPan({ s: cur.v0.s, x: cur.v0.x + p.x - cur.x0, y: cur.v0.y + p.y - cur.y0 }, size()));
    else if (cur.kind === "pull") {
      const dy = p.y - cur.y0;
      dismissRef.current?.move(dy >= 0 ? dy : rubberband(dy, size().h));
    }
  };

  const onPointerEnd = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    if (!pointers.current.has(e.pointerId)) return;
    const p = local(e.clientX, e.clientY);
    pointers.current.delete(e.pointerId);
    const cur = g.current;
    const left = pointers.current.size;
    if (cur.kind === "pinch") {
      if (left === 0) g.current = { kind: "idle" };
      else if (left === 1) g.current = { kind: "done" };
      else return beginPinch();
      return endPinch(cur.f);
    }
    if (cur.kind === "done") {
      if (left === 0) g.current = { kind: "idle" };
      return;
    }
    if (!("id" in cur) || cur.id !== e.pointerId) return;
    g.current = { kind: "idle" };
    if (cur.kind === "pending") {
      if (cancelled) return;
      // A tap. Two in quick succession at the same spot: zoom in there, or back out.
      const now = performance.now();
      const last = lastTap.current;
      if (last && now - last.t < DOUBLE_TAP_MS && Math.hypot(p.x - last.x, p.y - last.y) < DOUBLE_TAP_PX) {
        lastTap.current = null;
        const m = cap();
        setMaxZoom(m);
        ph.current?.to(0);
        animateView(doubleTapView(view(), p.x, p.y, size(), m));
      } else lastTap.current = { t: now, x: p.x, y: p.y };
      return;
    }
    lastTap.current = null;
    if (cur.kind === "turn") releaseTurn(cur.p0, cancelled);
    else if (cur.kind === "pan") {
      const v = view();
      const fvx = cancelled ? 0 : vx.current.get();
      const fvy = cancelled ? 0 : vy.current.get();
      animateView(flingView(v, fvx, fvy, size(), cap()), { vx: fvx, vy: fvy, config: PAN_SPRING });
    } else if (cur.kind === "pull") {
      const dy = p.y - cur.y0;
      dismissRef.current?.end(cancelled ? 0 : dy, cancelled ? 0 : vy.current.get());
    }
  };

  // Wheel: ctrl+wheel (and a trackpad pinch, which arrives as ctrl+wheel) zooms anywhere; in full screen a plain
  // wheel zooms too. Native, non-passive listener so the page (and the browser's own zoom) don't move.
  const wheel = useRef<{ s: number; timer: number; f: Pt }>({ s: 1, timer: 0, f: { x: 0, y: 0 } });
  const gesture = useRef<{ s0: number } | null>(null);
  useEffect(() => {
    const el = surface.current;
    if (!el) return;
    const settleWheel = () => {
      const w = wheel.current;
      w.timer = 0;
      animateViewRef.current(settleView(viewRef.current(), sizeRef.current(), capRef.current(), w.f.x, w.f.y));
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !full) return;
      if (!e.ctrlKey && e.shiftKey) return;
      e.preventDefault();
      stopPlayRef.current();
      const w = wheel.current;
      const v = viewRef.current();
      if (!w.timer) w.s = v.s;
      const max = capRef.current();
      w.s = Math.max(1 / 1.6, Math.min(max * 1.6, w.s * wheelFactor(e.deltaY, e.deltaMode, e.ctrlKey)));
      const f = localRef.current(e.clientX, e.clientY);
      w.f = f;
      setViewRef.current(rubberPan(zoomAbout(v, rubberScale(w.s, 1, max), f.x, f.y), sizeRef.current()));
      window.clearTimeout(w.timer);
      w.timer = window.setTimeout(settleWheel, 160);
    };
    // Safari's trackpad pinch (gesture events), only when no touch pointers are down (iOS sends both).
    type GestureEv = Event & { scale: number; clientX: number; clientY: number };
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      if (pointers.current.size) return;
      gesture.current = { s0: viewRef.current().s };
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const ge = e as GestureEv;
      if (!gesture.current || pointers.current.size) return;
      const f = localRef.current(ge.clientX, ge.clientY);
      wheel.current.f = f;
      setViewRef.current(rubberPan(zoomAbout(viewRef.current(), rubberScale(gesture.current.s0 * ge.scale, 1, capRef.current()), f.x, f.y), sizeRef.current()));
    };
    const onGestureEnd = (e: Event) => {
      e.preventDefault();
      if (!gesture.current) return;
      gesture.current = null;
      settleWheel();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("gesturestart", onGestureStart);
    el.addEventListener("gesturechange", onGestureChange);
    el.addEventListener("gestureend", onGestureEnd);
    const w = wheel.current;
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("gesturestart", onGestureStart);
      el.removeEventListener("gesturechange", onGestureChange);
      el.removeEventListener("gestureend", onGestureEnd);
      window.clearTimeout(w.timer);
    };
  }, [full]);
  // The native listeners call the latest closures.
  const viewRef = useRef(view);
  const setViewRef = useRef(setView);
  const animateViewRef = useRef(animateView);
  const sizeRef = useRef(size);
  const localRef = useRef(local);
  const capRef = useRef(cap);
  const stopPlayRef = useRef(stopPlay);
  useLayoutEffect(() => {
    viewRef.current = view;
    setViewRef.current = setView;
    animateViewRef.current = animateView;
    sizeRef.current = size;
    localRef.current = local;
    capRef.current = cap;
    stopPlayRef.current = stopPlay;
  });

  const markLoaded = (a: Angle, src: string) => setLoaded((l) => (l[a] === src ? l : { ...l, [a]: src }));

  const restAngle = ANGLES[rest];
  const restMissing = !present[rest];
  const turning = restMissing && pending.includes(restAngle);
  const rendered = present.filter(Boolean).length;
  const zoomText = `${zoomLevel.toFixed(zoomLevel % 1 ? 1 : 0)}x`;

  return (
    <div className={cn("@container absolute inset-0", className)} data-portrait-variant={variant}>
      <div
        ref={surface}
        role="slider"
        tabIndex={0}
        aria-label={`${label}. Drag or use the left and right arrow keys to turn. Plus and minus zoom, 0 resets.`}
        aria-valuemin={0}
        aria-valuemax={N - 1}
        aria-valuenow={rest}
        aria-valuetext={`${ANGLE_LABEL[restAngle]}${turning ? ", rendering" : ""}${zoomed ? `, zoomed ${zoomText}` : ""}`}
        data-portrait-angle={restAngle}
        data-portrait-zoomed={zoomed ? "true" : "false"}
        className={cn(
          "absolute inset-0 select-none outline-none [border-radius:inherit] focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-inset",
          zoomed ? "cursor-move" : "cursor-grab active:cursor-grabbing",
          // Inline at 1x vertical drags still scroll the page; zoomed (or full screen) every touch is ours.
          full || zoomed ? "touch-none" : "touch-pan-y",
        )}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") step(1);
          else if (e.key === "ArrowRight") step(-1);
          else if (e.key === "Home") {
            stopPlay();
            goTo(Math.round((s.current?.value ?? 0) / N) * N);
          } else if (e.key === "+" || e.key === "=") zoomStep(1);
          else if (e.key === "-" || e.key === "_") zoomStep(-1);
          else if (e.key === "0") zoomReset();
          else return;
          e.preventDefault();
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => onPointerEnd(e, false)}
        onPointerCancel={(e) => onPointerEnd(e, true)}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") {
            ph.current?.to(0);
            px.current?.to(0);
            py.current?.to(0);
          }
        }}
      >
        <div ref={stack} className="absolute inset-0 overflow-hidden [border-radius:inherit] transition-[filter] duration-300 motion-reduce:transition-none">
          <div ref={zoomEl} className="absolute inset-0 origin-center" data-portrait-zoom>
            <div ref={parEl} className="absolute inset-0 origin-center">
              {ANGLES.map((a, i) =>
                frames[a] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={a}
                    ref={(el) => {
                      imgs.current[i] = el;
                      // Already decoded before hydration attached onLoad (cached image): count it now.
                      if (el?.complete && el.naturalWidth > 0) queueMicrotask(() => markLoaded(a, frames[a]!));
                    }}
                    src={frames[a]!}
                    alt=""
                    draggable={false}
                    decoding="async"
                    onLoad={() => markLoaded(a, frames[a]!)}
                    className="pointer-events-none absolute inset-0 size-full object-cover will-change-[opacity]"
                    style={{ opacity: 0 }}
                  />
                ) : null,
              )}
            </div>
          </div>
        </div>
      </div>

      {turning && (
        <div className="pointer-events-none absolute inset-x-0 top-[42%] z-[4] flex justify-center" aria-hidden>
          <span className="hud rounded-pin border border-line-strong bg-canvas/85 px-2 py-1 text-ink motion-safe:animate-pulse">Turning</span>
        </div>
      )}

      {/* A sharper copy of this frame is being made for the zoom; it swaps in when ready. */}
      {!turning && sharpening.includes(restAngle) && (
        <div className={cn("pointer-events-none absolute inset-x-0 z-[4] flex justify-center", full ? "top-4" : "top-3")} role="status">
          <span className="rounded-full border border-line-strong bg-canvas/80 px-3 py-1 text-small text-ink-2 shadow-1 backdrop-blur-sm">Sharpening</span>
        </div>
      )}

      {/* Zoomed in a small mirror without zoom buttons: one tap back to the whole picture. */}
      {zoomed && !full && (
        <div className="pointer-events-none absolute inset-x-0 top-[13%] z-[4] flex justify-center @min-[23rem]:hidden">
          <button
            type="button"
            onClick={zoomReset}
            aria-label="Zoom out to the whole portrait"
            className="pointer-events-auto min-h-9 rounded-full border border-line-strong bg-canvas/80 px-3 text-small tabular-nums text-ink-2 shadow-1 backdrop-blur-sm transition-transform duration-150 ease-[var(--ease)] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            {zoomText}
          </button>
        </div>
      )}

      <div className={cn("pointer-events-none absolute inset-x-3 z-[4] flex items-center justify-between gap-2", full ? "bottom-4" : "bottom-3")}>
        <TurnButton label="Turn left" onClick={() => step(1)}>
          <ChevronIcon dir="left" size={18} />
        </TurnButton>
        <div className="flex items-center gap-1.5">
          <div className={cn("items-center gap-1 rounded-full border border-line-strong bg-canvas/70 p-0.5 backdrop-blur-sm", full ? "flex" : "hidden @min-[23rem]:flex")}>
            <TurnButton bare label="Zoom out" disabled={!zoomed} onClick={() => zoomStep(-1)}>
              <MinusGlyph />
            </TurnButton>
            <button
              type="button"
              onClick={zoomReset}
              disabled={!zoomed}
              aria-label={zoomed ? `Zoom ${zoomText}. Reset to the whole portrait` : "Zoom 1x"}
              className="pointer-events-auto min-w-9 rounded-full px-1 text-small tabular-nums text-ink-2 enabled:hover:text-ink disabled:text-ink-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              data-testid="portrait-zoom-level"
            >
              {zoomText}
            </button>
            <TurnButton bare label="Zoom in" disabled={zoomLevel >= maxZoom - 0.05} onClick={() => zoomStep(1)}>
              <PlusIcon size={18} />
            </TurnButton>
          </div>
          {rendered > 1 && (
            <TurnButton label={playing ? "Stop turning" : reduced ? "Turn one angle" : "Turn around"} pressed={playing} onClick={turnAround}>
              {playing ? <StopGlyph /> : <TurnAroundGlyph />}
            </TurnButton>
          )}
          {onExpand && !full && (
            <TurnButton label="Full screen" onClick={onExpand} data-portrait-expand>
              <ExpandGlyph />
            </TurnButton>
          )}
        </div>
        <TurnButton label="Turn right" onClick={() => step(-1)}>
          <ChevronIcon dir="right" size={18} />
        </TurnButton>
      </div>
    </div>
  );
}

function TurnButton({
  label,
  onClick,
  children,
  disabled,
  pressed,
  bare,
  ...rest
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  disabled?: boolean;
  pressed?: boolean;
  bare?: boolean;
  [data: `data-${string}`]: unknown;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      {...rest}
      className={cn(
        "pointer-events-auto grid shrink-0 place-items-center rounded-full text-ink-2",
        "transition-[background-color,color,transform] duration-150 ease-[var(--ease)] enabled:hover:bg-surface-2 enabled:hover:text-ink enabled:active:scale-95 enabled:active:duration-75",
        "disabled:text-ink-3/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
        bare ? "size-10" : "size-11 border border-line-strong bg-canvas/70 backdrop-blur-sm",
        pressed && "border-ink text-ink",
      )}
    >
      {children}
    </button>
  );
}

const Glyph = ({ children }: { children: React.ReactNode }) => (
  <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
    {children}
  </svg>
);
const MinusGlyph = () => (
  <Glyph>
    <path d="M5 12h14" />
  </Glyph>
);
/** Four corners pulling outward. */
const ExpandGlyph = () => (
  <Glyph>
    <path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" />
  </Glyph>
);
/** An arrow curving round a figure: turn all the way round. */
const TurnAroundGlyph = () => (
  <Glyph>
    <path d="M4.5 13.5c0 2.8 3.4 5 7.5 5s7.5-2.2 7.5-5-3.4-5-7.5-5c-1.3 0-2.5.2-3.5.6" />
    <path d="m10.5 6.8-2 2.3 2.4 1.9" />
  </Glyph>
);
const StopGlyph = () => (
  <Glyph>
    <rect x="7" y="7" width="10" height="10" rx="1.5" />
  </Glyph>
);
