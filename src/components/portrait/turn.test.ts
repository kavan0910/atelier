import { describe, expect, it } from "vitest";
import { stageLight, weatherKind } from "@/components/room/light";
import { blendAt, effectiveFrame, mod, restingFrame } from "./turn";

const all = [true, true, true, true, true, true];

describe("turn math", () => {
  it("wraps negative and large positions", () => {
    expect(mod(-1, 6)).toBe(5);
    expect(mod(13, 6)).toBe(1);
  });
  it("falls back to the nearest rendered frame", () => {
    const frontOnly = [true, false, false, false, false, false];
    expect(effectiveFrame(3, frontOnly)).toBe(0);
    expect(effectiveFrame(2, [true, true, false, false, false, true])).toBe(1);
    expect(effectiveFrame(4, [true, true, false, false, false, true])).toBe(5);
    expect(effectiveFrame(0, [false, false, false, false, false, false])).toBeNull();
  });
  it("crossfades between neighbours by drag progress", () => {
    expect(blendAt(0, all)).toEqual({ under: 0, over: 1, t: 0, missing: 0 });
    expect(blendAt(1.25, all)).toEqual({ under: 1, over: 2, t: 0.25, missing: 0 });
    expect(blendAt(-0.5, all)).toMatchObject({ under: 5, over: 0, t: 0.5 });
  });
  it("reports how much of the view is a stand-in", () => {
    const b = blendAt(0.75, [true, false, false, false, false, false])!;
    expect(b.under).toBe(0);
    expect(b.over).toBe(0);
    expect(b.missing).toBeCloseTo(0.75);
  });
  it("snaps to the nearest frame, projects flicks, caps at two frames", () => {
    expect(restingFrame(0.3, 0, 150)).toBe(0);
    expect(restingFrame(0.6, 0, 150)).toBe(1);
    expect(restingFrame(0.2, 3, 150)).toBeGreaterThanOrEqual(1);
    expect(restingFrame(0, 50, 150)).toBe(2);
    expect(restingFrame(0, -50, 150)).toBe(-2);
    // the cap is measured from where the drag started, not where the finger let go
    expect(restingFrame(-0.7, -50, 150, 0)).toBe(-2);
  });
});

describe("room light", () => {
  it("classifies WMO codes", () => {
    expect(weatherKind(0)).toBe("clear");
    expect(weatherKind(63)).toBe("rain");
    expect(weatherKind(75)).toBe("snow");
    expect(weatherKind(96)).toBe("storm");
  });
  it("turns the weather into the colour of the room light", () => {
    const w = (code: number, isDay = true) => ({ code, isDay, tempC: 12, precipitationProb: 50, windKph: 10 });
    expect(stageLight(w(0))).toBe("warm");
    expect(stageLight(w(3))).toBe("day");
    expect(stageLight(w(63))).toBe("rain");
    expect(stageLight(w(95))).toBe("rain");
    expect(stageLight(w(73))).toBe("snow");
    expect(stageLight(w(0, false))).toBe("evening");
    expect(stageLight(null)).toBe("warm");
  });
});
