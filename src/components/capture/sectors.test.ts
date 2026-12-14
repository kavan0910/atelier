import { describe, expect, it } from "vitest";
import { HITS_TO_FILL, allDone, clearSector, createTracker, guidance, liveFrameIds, offer, requiredDone, setManual, turnSpeed, type Sample, type Tracker } from "./sectors";
import { frameQuality, laplacianVariance } from "./image-quality";

let n = 0;
const sample = (yaw: number, over: Partial<Sample> = {}): Sample => ({ frameId: `f${n++}`, yaw, pitch: 0, sharpness: 200, brightness: 130, speed: 10, framed: true, ...over });
const feed = (t: Tracker, ...s: Sample[]) => s.reduce((acc, x) => offer(acc, x).tracker, t);

describe("sector filling", () => {
  it("fills a sector after a short hold, not on one lucky frame", () => {
    let t = createTracker("face");
    for (let i = 0; i < HITS_TO_FILL.face - 1; i++) t = feed(t, sample(29));
    expect(t.sectors.find((s) => s.target === 30)!.filled).toBe(false);
    const r = offer(t, sample(31));
    expect(r.justFilled).toBe(true);
    expect(r.target).toBe(30);
  });

  it("ignores yaw between sectors", () => {
    const r = offer(createTracker("face"), sample(45));
    expect(r.target).toBeNull();
    expect(r.keep).toBe(false);
  });

  it("keeps the sharpest, best-lit, best-aimed frame per sector", () => {
    let t = createTracker("face");
    const soft = sample(0, { sharpness: 40 });
    const sharp = sample(0, { sharpness: 400 });
    const sharpOff = sample(9, { sharpness: 400 });
    expect(offer(t, soft).keep).toBe(true);
    t = feed(t, soft);
    expect(offer(t, sharp).keep).toBe(true);
    t = feed(t, sharp);
    expect(offer(t, sharpOff).keep).toBe(false); // equally sharp but further off the target
    t = feed(t, sharpOff);
    expect(t.sectors[0].best!.frameId).toBe(sharp.frameId);
  });

  it("refuses dark, blown-out, blurred, fast, tilted or badly framed frames, and says why", () => {
    const t = createTracker("face");
    expect(offer(t, sample(0, { brightness: 20 })).problem).toBe("dark");
    expect(offer(t, sample(0, { brightness: 240 })).problem).toBe("bright");
    expect(offer(t, sample(0, { sharpness: 3 })).problem).toBe("blur");
    expect(offer(t, sample(0, { speed: 200 })).problem).toBe("fast");
    expect(offer(t, sample(0, { pitch: 35 })).problem).toBe("pitch");
    expect(offer(t, sample(0, { framed: false })).problem).toBe("framing");
    expect(offer(t, sample(0, { brightness: 20 })).keep).toBe(false);
  });

  it("body sectors wrap around 0/360", () => {
    let t = createTracker("body");
    t = feed(t, sample(350), sample(352), sample(355));
    expect(t.sectors.find((s) => s.target === 0)!.filled).toBe(true);
    t = feed(t, sample(312), sample(318), sample(320));
    expect(t.sectors.find((s) => s.target === 315)!.filled).toBe(true);
  });

  it("face completes without the optional full turns", () => {
    let t = createTracker("face");
    for (const target of [0, 30, -30, 60, -60]) t = setManual(t, target, `m${target}`, null);
    expect(requiredDone(t)).toBe(true);
    expect(allDone(t)).toBe(false);
  });

  it("a manual photo wins until it is retaken", () => {
    let t = setManual(createTracker("face"), 0, "manual", 2);
    expect(t.sectors[0]).toMatchObject({ filled: true, best: { frameId: "manual", manual: true, yaw: 2 } });
    expect(offer(t, sample(0, { sharpness: 9999 })).keep).toBe(false);
    t = clearSector(t, 0);
    expect(t.sectors[0]).toMatchObject({ filled: false, best: null, hits: 0 });
    expect(liveFrameIds(t).size).toBe(0);
  });

  it("measures turn speed, wrapping for the body", () => {
    expect(turnSpeed("face", 0, 10, 100)).toBeCloseTo(100);
    expect(turnSpeed("body", 355, 5, 500)).toBeCloseTo(20);
    expect(turnSpeed("face", null, 10, 100)).toBe(0);
  });
});

describe("guidance", () => {
  it("points the head toward the nearest empty sector in the person's own left/right", () => {
    let t = createTracker("face");
    t = setManual(t, 0, "a", null);
    expect(guidance(t, { yaw: 2, problem: null }).text).toMatch(/to your (right|left)/);
    t = setManual(t, -30, "b", null);
    expect(guidance(t, { yaw: 2, problem: null }).text).toBe("Turn slowly to your right.");
    expect(guidance(t, { yaw: 15, problem: null }).text).toBe("Turn a little more to your right.");
    expect(guidance(t, { yaw: 30, problem: null }).text).toBe("Hold still.");
  });

  it("asks for the optional full turns only after the required ones", () => {
    let t = createTracker("face");
    for (const target of [0, 30, -30, 60, -60]) t = setManual(t, target, `m${target}`, null);
    expect(guidance(t, { yaw: 60, problem: null }).text).toBe("Turn all the way to your right if you can.");
  });

  it("fixes problems before aiming", () => {
    const t = createTracker("face");
    expect(guidance(t, { yaw: null, problem: "framing" }).text).toBe("Bring your face into the circle.");
    expect(guidance(t, { yaw: 0, problem: "dark" }).text).toMatch(/too dark/);
    expect(guidance(t, { yaw: 0, problem: "pitch" }, 30).text).toBe("Lower your chin a little.");
  });

  it("keeps the body turning one way", () => {
    const t = feed(createTracker("body"), sample(0), sample(1), sample(2));
    expect(guidance(t, { yaw: 2, problem: null }).text).toBe("Turn slowly to your right.");
    expect(guidance(t, { yaw: 92, problem: null }).text).toBe("Hold still.");
    const skipped = setManual(t, 45, "m45", null);
    expect(guidance(skipped, { yaw: 20, problem: null }).text).toBe("Keep turning slowly to your right.");
  });

  it("says when everything is captured", () => {
    let t = createTracker("body");
    for (const s of t.sectors) t = setManual(t, s.target, `x${s.target}`, null);
    expect(guidance(t, { yaw: 0, problem: null })).toEqual({ text: "All angles captured.", tone: "done" });
  });
});

describe("image quality", () => {
  it("scores a sharp edge above a blurred one, and reads brightness", () => {
    const w = 32,
      h = 32;
    const sharp = new Uint8Array(w * h).map((_, i) => ((i % w) < 16 ? 30 : 220));
    const blurred = new Uint8Array(w * h).map((_, i) => 30 + Math.round(((i % w) / (w - 1)) * 190));
    expect(laplacianVariance(sharp, w, h)).toBeGreaterThan(laplacianVariance(blurred, w, h) * 10);
    const rgba = new Uint8Array(w * h * 4).fill(100);
    expect(frameQuality(rgba, w, h).brightness).toBeCloseTo(100, 0);
    expect(frameQuality(rgba, w, h).sharpness).toBe(0);
  });
});
