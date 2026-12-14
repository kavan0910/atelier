import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { beginPlan, canDelete, changedKinds, cleanBodyPhotos, clearEdit, commitPlan, readEdit, revertPlan, writeEdit, type PhotoEdit } from "./photo-history";

const OLD = { front: "u/p/front-1.jpg", side: "u/p/side-1.jpg", back: "u/p/back-1.jpg" };

describe("photo history (edit your avatar)", () => {
  it("snapshots the current set when an edit starts, and keeps the first snapshot on a second round", () => {
    const e = beginPlan(null, OLD, 5);
    expect(e).toEqual({ previous: OLD, startedAt: 5 });
    expect(e.previous).not.toBe(OLD);
    const again = beginPlan(e, { ...OLD, front: "u/p/front-2.jpg" }, 9);
    expect(again).toBe(e);
  });

  it("protects the previous photos from deletion while the edit is open", () => {
    const e: PhotoEdit = { previous: OLD, startedAt: 1 };
    expect(canDelete(OLD.front, e)).toBe(false);
    expect(canDelete("u/p/front-2.jpg", e)).toBe(true);
    expect(canDelete(OLD.front, null)).toBe(true);
    expect(canDelete(undefined, null)).toBe(false);
  });

  it("keep new deletes only the old files the new set no longer uses", () => {
    const e: PhotoEdit = { previous: OLD, startedAt: 1 };
    const current = { ...OLD, front: "u/p/front-2.jpg" };
    expect(commitPlan(e, current)).toEqual({ remove: [OLD.front] });
    expect(commitPlan(e, OLD)).toEqual({ remove: [] });
  });

  it("go back restores the old set and deletes only the new files", () => {
    const e: PhotoEdit = { previous: { front: OLD.front }, startedAt: 1 };
    const current = { front: "u/p/front-2.jpg", back: "u/p/back-2.jpg" };
    const r = revertPlan(e, current);
    expect(r.bodyPhotos).toEqual({ front: OLD.front });
    expect(r.remove.sort()).toEqual(["u/p/back-2.jpg", "u/p/front-2.jpg"]);
    // a kind the edit didn't touch survives the revert
    expect(revertPlan({ previous: OLD, startedAt: 1 }, { ...OLD, side: "u/p/side-2.jpg" }).remove).toEqual(["u/p/side-2.jpg"]);
  });

  it("lists the changed kinds", () => {
    expect(changedKinds(OLD, { ...OLD, back: undefined })).toEqual(["back"]);
    expect(changedKinds(OLD, OLD)).toEqual([]);
  });

  it("ignores junk in the stored JSON", () => {
    expect(cleanBodyPhotos({ front: "a.jpg", side: 3, face: "x", back: "" })).toEqual({ front: "a.jpg" });
    expect(cleanBodyPhotos(null)).toEqual({});
  });

  describe("files", () => {
    let dir = "";
    afterEach(async () => dir && fs.rm(dir, { recursive: true, force: true }));

    it("writes, reads and clears the open edit", async () => {
      dir = await fs.mkdtemp(path.join(os.tmpdir(), "atelier-edit-"));
      expect(await readEdit(dir)).toBeNull();
      await writeEdit(path.join(dir, "p"), { previous: OLD, startedAt: 7 });
      expect(await readEdit(path.join(dir, "p"))).toEqual({ previous: OLD, startedAt: 7 });
      await clearEdit(path.join(dir, "p"));
      expect(await readEdit(path.join(dir, "p"))).toBeNull();
      await clearEdit(path.join(dir, "p")); // idempotent
    });
  });
});
