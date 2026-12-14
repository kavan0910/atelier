import { makeTestDb } from "../../../test/helpers/db";
import { beforeEach, describe, expect, it } from "vitest";
import type { CategoryGroup } from "../db/schema";
import { laundryAfterWear } from "./constants";
import { createItem, getOwnedCleanItems, groupAsSet, listItems, markClean, markWorn, ungroup, deleteItem, type Db } from "./core";

async function makeDb(): Promise<Db> {
  const { sqlite, db } = await makeTestDb();
  sqlite.exec(`INSERT INTO users (id, email, display_name, created_at) VALUES ('u1', 'a@x', 'A', 0), ('u2', 'b@x', 'B', 0);`);
  return db as unknown as Db;
}

let db: Db;
beforeEach(async () => {
  db = await makeDb();
});

const add = (group: CategoryGroup, extra: Partial<Parameters<typeof createItem>[2]> = {}, user = "u1") =>
  createItem(db, user, { categoryGroup: group, category: group, status: "owned", ...extra });

describe("laundryAfterWear", () => {
  it.each([
    ["top", "laundry"], ["bottom", "laundry"], ["one_piece", "laundry"], ["ethnic_top", "laundry"],
    ["ethnic_bottom", "laundry"], ["ethnic_set", "laundry"], ["activewear", "laundry"],
    ["outerwear", "clean"], ["footwear", "clean"], ["accessory", "clean"], ["jewellery", "clean"],
    ["watch", "clean"], ["bag", "clean"], ["drape", "clean"],
  ] as const)("%s → %s", (g, state) => {
    expect(laundryAfterWear(g)).toBe(state);
  });
});

describe("markWorn", () => {
  it("applies laundry rules per category group, bumps wearCount and sets wornAt", () => {
    const shirt = add("top");
    const kurta = add("ethnic_top", { wearCount: 4 });
    const blazer = add("outerwear");
    const loafers = add("footwear");
    const watch = add("watch");
    const gym = add("activewear");

    const out = markWorn(db, "u1", [shirt.id, kurta.id, blazer.id, loafers.id, watch.id, gym.id], "2026-11-20");
    const byId = Object.fromEntries(out.map((i) => [i.id, i]));

    expect(byId[shirt.id].laundry).toBe("laundry");
    expect(byId[kurta.id].laundry).toBe("laundry");
    expect(byId[gym.id].laundry).toBe("laundry");
    expect(byId[blazer.id].laundry).toBe("clean");
    expect(byId[loafers.id].laundry).toBe("clean");
    expect(byId[watch.id].laundry).toBe("clean");

    expect(byId[shirt.id].wearCount).toBe(1);
    expect(byId[kurta.id].wearCount).toBe(5);
    const d = new Date(byId[shirt.id].wornAt!);
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 10, 20]);
  });

  it("never touches another user's items and keeps the latest wornAt", () => {
    const mine = add("top");
    const theirs = add("top", {}, "u2");
    markWorn(db, "u1", [mine.id], new Date(2026, 10, 25).getTime());
    const out = markWorn(db, "u1", [mine.id, theirs.id], new Date(2026, 10, 1).getTime());
    expect(out).toHaveLength(1);
    expect(out[0].wearCount).toBe(2);
    expect(new Date(out[0].wornAt!).getDate()).toBe(25);
    expect(listItems(db, "u2")[0].wearCount).toBe(0);
  });

  it("removes laundry items from the stylist pool until marked clean", () => {
    const shirt = add("top");
    const shoes = add("footwear");
    markWorn(db, "u1", [shirt.id, shoes.id]);
    expect(getOwnedCleanItems(db, "u1").map((i) => i.id)).toEqual([shoes.id]);
    markClean(db, "u1", [shirt.id]);
    expect(getOwnedCleanItems(db, "u1").map((i) => i.id).sort()).toEqual([shirt.id, shoes.id].sort());
  });
});

describe("listItems filters", () => {
  it("filters by status, group, colour family, occasion and search", () => {
    add("top", { name: "Navy oxford shirt", colors: [{ name: "navy", hex: "#1d2a4a" }], occasions: ["work"] });
    add("ethnic_top", { name: "Ivory chikankari kurta", colors: [{ name: "ivory", hex: "#f6f1e4" }], occasions: ["festive"], embellishment: ["chikankari"] });
    add("top", { name: "Wish tee", status: "wishlist" });
    expect(listItems(db, "u1")).toHaveLength(2);
    expect(listItems(db, "u1", { status: ["owned", "wishlist"] })).toHaveLength(3);
    expect(listItems(db, "u1", { categoryGroup: "ethnic_top" })[0].name).toMatch(/kurta/);
    expect(listItems(db, "u1", { color: "navy" })[0].name).toMatch(/oxford/);
    expect(listItems(db, "u1", { occasion: "festive" })).toHaveLength(1);
    expect(listItems(db, "u1", { q: "chikankari ivory" })).toHaveLength(1);
  });
});

describe("sets", () => {
  it("groups, ungroups and dissolves singleton sets", () => {
    const a = add("ethnic_top"), b = add("ethnic_bottom"), c = add("drape");
    const setId = groupAsSet(db, "u1", [a.id, b.id, c.id]);
    expect(listItems(db, "u1").every((i) => i.setId === setId)).toBe(true);
    ungroup(db, "u1", [c.id]);
    deleteItem(db, "u1", b.id);
    expect(listItems(db, "u1").find((i) => i.id === a.id)!.setId).toBeNull();
  });
});
