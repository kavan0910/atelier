import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";
import { ANGLES } from "./angles";
import { captureRefsFor, capturesFingerprint, cleanFrames, targetLabel, type CaptureFrame } from "./captures";
import { carryOver, clearAll, decide, readIndex, saveSet, type NewFrame } from "./capture-store";
import { identityHash } from "./core";
import { MEDIAPIPE_VERSION } from "@/components/capture/runtime";
import { captureForm } from "@/components/capture/api";
import { createTracker, setManual } from "@/components/capture/sectors";

const sha = (c: string) => c.repeat(64).slice(0, 64);
const frame = (kind: "face" | "body", target: number, yaw = target): CaptureFrame => ({
  id: `${kind}:${target}`,
  kind,
  target,
  yaw,
  pitch: 0,
  path: `uploads/u1/profile/captures/s/${kind}_${target}.jpg`,
  sha: sha("a"),
  manual: false,
});

const all = [0, 30, -30, 60, -60, 90, -90].map((t) => frame("face", t)).concat([0, 45, 90, 135, 180, 225, 270, 315].map((t) => frame("body", t)));

describe("angle → real reference mapping", () => {
  it("picks the body frame from the same angle and, for sides and three-quarters, the closest face frame", () => {
    const m = Object.fromEntries(ANGLES.map((a) => [a, captureRefsFor(a, all)]));
    expect(m.front.body!.target).toBe(0);
    expect(m.front.face!.target).toBe(0);
    expect(m["three-quarter-left"].body!.target).toBe(45);
    expect(m["three-quarter-left"].face!.target).toBe(60); // 30 and 60 tie at 15°: the stronger turn wins
    expect(m["side-left"]).toMatchObject({ body: { target: 90 }, face: { target: 90 } });
    expect(m.back.body!.target).toBe(180);
    expect(m.back.face).toBeNull();
    expect(m["side-right"]).toMatchObject({ body: { target: 270 }, face: { target: -90 } });
    expect(m["three-quarter-right"]).toMatchObject({ body: { target: 315 }, face: { target: -60 } });
  });

  it("uses the measured yaw, not the sector, and skips frames too far away", () => {
    const frames = [frame("body", 45, 70), frame("face", 30, 33)];
    expect(captureRefsFor("three-quarter-left", frames)).toEqual({ body: frames[0], face: frames[1] });
    expect(captureRefsFor("side-left", frames).face).toBeNull(); // 57° away
    expect(captureRefsFor("back", frames).body).toBeNull();
    expect(captureRefsFor("front", [])).toEqual({ body: null, face: null });
  });

  it("names angles from the person's point of view", () => {
    expect(targetLabel("face", 30)).toBe("Turned 30° right");
    expect(targetLabel("face", -60)).toBe("Turned 60° left");
    expect(targetLabel("body", 270)).toBe("Turned 90° left");
    expect(targetLabel("body", 180)).toBe("Back");
    expect(targetLabel("body", 0)).toBe("Front");
  });
});

describe("capture cache key", () => {
  const base = { front: new Uint8Array([1]), hints: "", model: "m" };
  it("changes when any frame's bytes or measured angle change, but not with order", () => {
    const k = identityHash({ ...base, captures: capturesFingerprint(all) });
    expect(identityHash({ ...base, captures: capturesFingerprint([...all].reverse()) })).toBe(k);
    expect(identityHash({ ...base })).not.toBe(k);
    const changed = all.map((f, i) => (i === 3 ? { ...f, sha: sha("b") } : f));
    expect(identityHash({ ...base, captures: capturesFingerprint(changed) })).not.toBe(k);
    const turned = all.map((f, i) => (i === 3 ? { ...f, yaw: f.yaw + 9 } : f));
    expect(identityHash({ ...base, captures: capturesFingerprint(turned) })).not.toBe(k);
  });

  it("an empty capture list keys like no captures (photos-only users keep their renders)", () => {
    expect(identityHash({ ...base, captures: capturesFingerprint([]) })).toBe(identityHash({ ...base }));
  });
});

describe("cleanFrames", () => {
  it("drops malformed entries and unknown targets, one per id", () => {
    const out = cleanFrames([
      frame("face", 30),
      { ...frame("face", 30), yaw: 31 },
      { ...frame("face", 45) },
      { ...frame("body", 90), sha: "nope" },
      { kind: "hat", target: 0 },
      null,
      { ...frame("body", 270), yaw: -90 },
    ]);
    expect(out.map((f) => f.id)).toEqual(["face:30", "body:270"]);
    expect(out[0].yaw).toBe(31);
    expect(out[1].yaw).toBe(270);
    expect(cleanFrames("x")).toEqual([]);
  });
});

describe("capture store", () => {
  let dir: string;
  let data: string;
  beforeEach(async () => {
    data = await fs.mkdtemp(path.join(os.tmpdir(), "atelier-cap-"));
    dir = path.join(data, "uploads", "u1", "profile", "captures");
  });
  afterEach(() => fs.rm(data, { recursive: true, force: true }));
  const nf = (kind: "face" | "body", target: number, body = `${kind}${target}`): NewFrame => ({ kind, target, yaw: target + 1, pitch: null, manual: false, jpeg: Buffer.from(body) });

  it("saves a first set with hashes and relative paths, nothing to decide", async () => {
    const idx = await saveSet(dir, data, [nf("face", 0), nf("body", 180)]);
    expect(idx.previous).toBeNull();
    expect(idx.current!.frames.map((f) => f.id).sort()).toEqual(["body:180", "face:0"]);
    const f = idx.current!.frames.find((x) => x.id === "body:180")!;
    expect(f.path.startsWith("uploads/u1/profile/captures/")).toBe(true);
    expect(await fs.readFile(path.join(data, f.path), "utf8")).toBe("body180");
    expect(f.sha).toMatch(/^[0-9a-f]{64}$/);
    expect(await readIndex(dir)).toEqual(idx);
  });

  it("a recapture replaces only the retaken angles, keeps the old set until decided, and can go back", async () => {
    const first = await saveSet(dir, data, [nf("face", 0, "old-face"), nf("body", 180, "old-back")], 1000);
    const second = await saveSet(dir, data, [nf("body", 180, "new-back")], 2000);
    expect(second.previous!.id).toBe(first.current!.id);
    const byId = Object.fromEntries(second.current!.frames.map((f) => [f.id, f]));
    expect(await fs.readFile(path.join(data, byId["body:180"].path), "utf8")).toBe("new-back");
    expect(await fs.readFile(path.join(data, byId["face:0"].path), "utf8")).toBe("old-face"); // carried over (copied)
    expect(byId["face:0"].path).not.toBe(first.current!.frames.find((f) => f.id === "face:0")!.path);

    // A third save before deciding: the original set stays the one to go back to.
    const third = await saveSet(dir, data, [nf("face", 30)], 3000);
    expect(third.previous!.id).toBe(first.current!.id);
    await expect(fs.stat(path.join(dir, second.current!.id))).rejects.toThrow();

    const back = await decide(dir, "revert");
    expect(back).toEqual({ current: first.current, previous: null });
    await expect(fs.stat(path.join(dir, third.current!.id))).rejects.toThrow();
  });

  it("Keep new deletes the previous set's files", async () => {
    const first = await saveSet(dir, data, [nf("face", 0)], 1000);
    await saveSet(dir, data, [nf("face", 0, "new")], 2000);
    const kept = await decide(dir, "commit");
    expect(kept.previous).toBeNull();
    await expect(fs.stat(path.join(dir, first.current!.id))).rejects.toThrow();
    expect(await clearAll(dir)).toEqual({ current: null, previous: null });
    expect(await readIndex(dir)).toEqual({ current: null, previous: null });
  });

  it("carryOver skips what was retaken", () => {
    expect(carryOver({ id: "abcdef", savedAt: 0, frames: [frame("face", 0), frame("body", 90)] }, ["face:0"]).map((f) => f.id)).toEqual(["body:90"]);
    expect(carryOver(null, [])).toEqual([]);
  });
});

describe("upload form", () => {
  it("sends one file per filled sector with its measured angle", async () => {
    let face = createTracker("face");
    face = setManual(face, 30, "a", 28);
    const body = setManual(createTracker("body"), 180, "b", null);
    const frames = new Map([
      ["a", new Blob(["x"], { type: "image/jpeg" })],
      ["b", new Blob(["y"], { type: "image/jpeg" })],
    ]);
    const { form, count } = captureForm([face, body], frames);
    expect(count).toBe(2);
    expect(JSON.parse(String(form.get("meta")))).toEqual([
      { kind: "face", target: 30, yaw: 28, pitch: null, manual: true, field: "f0" },
      { kind: "body", target: 180, yaw: 180, pitch: null, manual: true, field: "f1" },
    ]);
    expect(form.get("f1")).toBeInstanceOf(Blob);
  });
});

describe("tracking runtime", () => {
  it("pins the same MediaPipe version that is installed (the runtime URL carries it)", () => {
    const pkg = JSON.parse(readFileSync(path.resolve("node_modules/@mediapipe/tasks-vision/package.json"), "utf8")) as { version: string };
    expect(pkg.version).toBe(MEDIAPIPE_VERSION);
  });
});
