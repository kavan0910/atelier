/**
 * A tiny, interruptible spring for things you touch (sheet drag, Lineup, PushIn, Orbit, HangerRail sway).
 * Lives here for import stability; also re-exported from "@/components/studio".
 *
 * Parameters follow Apple's designer-friendly pair rather than mass/stiffness/damping:
 *  - `damping`: damping ratio. 1 = critically damped (no overshoot, the default). < 1 overshoots; use it only
 *    when the gesture carried momentum (a flick, a push on a hanger).
 *  - `response`: seconds to (roughly) reach the target. Not a duration; the settle time emerges.
 *
 * A spring always starts from the current value and velocity, so re-targeting mid-flight never jumps:
 *
 *   const s = spring(0, { damping: 1, response: 0.35 }, (x) => (el.style.transform = `translateY(${x}px)`));
 *   s.to(400);                       // animate
 *   s.to(0, { velocity: -1800 });    // reverse mid-flight, handing off the finger's velocity (px/s)
 *   s.impulse(120);                  // add velocity (e.g. a push on a hanger) without changing the target
 *   s.set(80);                       // jump (1:1 drag tracking); stops motion
 */
export type SpringConfig = { damping?: number; response?: number };

export type Spring = {
  readonly value: number;
  readonly velocity: number;
  to: (target: number, opts?: { velocity?: number; config?: SpringConfig; onRest?: () => void }) => void;
  impulse: (dv: number) => void;
  set: (value: number) => void;
  stop: () => void;
};

export const SPRINGS = {
  /** Default UI motion: no overshoot. */
  ui: { damping: 1, response: 0.35 },
  /** Sheets and drawers after a drag (Apple ships 0.8 / 0.3). */
  sheet: { damping: 0.85, response: 0.32 },
  /** A hanger swinging from its hook after a push. */
  swing: { damping: 0.32, response: 0.55 },
  /** Studio camera: PushIn zoom and pan. Critically damped, a touch slower than UI. */
  camera: { damping: 1, response: 0.5 },
  /** Lineup / Orbit settling on a new centre item (keyboard, click, slow drag). */
  lineup: { damping: 1, response: 0.42 },
  /** Lineup / Orbit after a flick: the only place a little overshoot is allowed. */
  flick: { damping: 0.82, response: 0.45 },
  /** HangerRail sway: garments settle back on their hooks after the rail stops. */
  sway: { damping: 0.42, response: 0.9 },
} satisfies Record<string, SpringConfig>;

export function spring(initial: number, config: SpringConfig, onUpdate: (x: number) => void): Spring {
  let x = initial;
  let v = 0;
  let target = initial;
  let cfg = { damping: 1, response: 0.35, ...config };
  let raf = 0;
  let last = 0;
  let onRest: (() => void) | undefined;

  const step = (now: number) => {
    const dt = Math.min(0.064, (now - (last || now)) / 1000);
    last = now;
    const k = (2 * Math.PI / cfg.response) ** 2; // stiffness (unit mass)
    const c = (4 * Math.PI * cfg.damping) / cfg.response; // damping coefficient
    // Semi-implicit Euler in small substeps: stable for stiff springs at 60/120 Hz.
    const n = Math.max(1, Math.ceil(dt / 0.004));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      v += (-k * (x - target) - c * v) * h;
      x += v * h;
    }
    onUpdate(x);
    if (Math.abs(v) < 0.5 && Math.abs(x - target) < 0.05) {
      x = target;
      v = 0;
      onUpdate(x);
      raf = 0;
      last = 0;
      const done = onRest;
      onRest = undefined;
      done?.();
      return;
    }
    raf = requestAnimationFrame(step);
  };
  const run = () => {
    if (!raf) {
      last = 0;
      raf = requestAnimationFrame(step);
    }
  };

  return {
    get value() {
      return x;
    },
    get velocity() {
      return v;
    },
    to(t, opts) {
      target = t;
      if (opts?.velocity !== undefined) v = opts.velocity;
      if (opts?.config) cfg = { ...cfg, ...opts.config };
      onRest = opts?.onRest;
      run();
    },
    impulse(dv) {
      v += dv;
      run();
    },
    set(value) {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      x = value;
      target = value;
      v = 0;
      onUpdate(x);
    },
    stop() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    },
  };
}

/** Where a flick would come to rest (Apple's exponential-decay projection). velocity in px/s. */
export function project(velocity: number, decelerationRate = 0.998) {
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/** Progressive resistance past a boundary: the further you pull, the less it follows. */
export function rubberband(overshoot: number, dimension: number, constant = 0.55) {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

/** Rolling pointer-velocity tracker (px/s) from the last ~100 ms of moves. */
export function velocityTracker() {
  let samples: { t: number; p: number }[] = [];
  return {
    reset() {
      samples = [];
    },
    add(p: number, t = performance.now()) {
      samples.push({ t, p });
      samples = samples.filter((s) => t - s.t < 100);
    },
    get() {
      if (samples.length < 2) return 0;
      const a = samples[0];
      const b = samples[samples.length - 1];
      return b.t === a.t ? 0 : ((b.p - a.p) / (b.t - a.t)) * 1000;
    },
  };
}
