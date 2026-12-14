/**
 * Seed the royalty-free DEMO wardrobe (SPEC §2 privacy, §12 quality).
 *
 * Usage (no npm script needed):
 *   npx tsx scripts/seed-demo.ts                 # seeds the local dev user ("dev-user")
 *   npx tsx scripts/seed-demo.ts --user <userId> # seeds another existing/new user id
 *   npx tsx scripts/seed-demo.ts --remove        # removes demo items for that user
 *   npx tsx scripts/seed-demo.ts --plans         # also adds a demo calendar (next 10 days) and a Montreal trip
 *
 * - Regenerates the SVG flat-lay illustrations in public/demo/wardrobe/ (procedural, see src/lib/wardrobe/demo-art.ts).
 * - Inserts ~45 owned items (a Toronto wardrobe, prices in CAD) with realistic tags. Idempotent: ids are stable
 *   ("demo_<userId>_<slug>"); re-running refreshes tags and images but keeps wear history (wearCount, wornAt, laundry)
 *   and never duplicates rows. Demo items no longer in the list (an older demo set) are deleted, with the saved looks
 *   and pair scores that used them.
 * - Writes only to the git-ignored DB at $ATELIER_DATA_DIR/atelier.db (default ./data). Tables must exist
 *   (run `npx drizzle-kit push` once if they don't).
 */
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { and, eq, like, sql } from "drizzle-orm";
import * as schema from "../src/lib/db/schema";
import type { CategoryGroup, Color, LaundryState } from "../src/lib/db/schema";
import { garmentSvg, type ArtSpec } from "../src/lib/wardrobe/demo-art";

type Demo = {
  slug: string;
  art: ArtSpec;
  name: string;
  group: CategoryGroup;
  category: string;
  sub?: string;
  colors: Color[];
  pattern?: string;
  fabric?: string;
  warmth: number;
  formality: number;
  seasons: string[];
  occasions: string[];
  fit?: string;
  brand?: string;
  price?: number;
  currency?: "INR" | "CAD";
  embellishment?: string[];
  set?: string;
  metal?: "gold" | "silver" | "rose_gold" | "mixed";
  statement?: number;
  wears?: number;
  laundry?: LaundryState;
};

const ALL = ["spring", "summer", "autumn", "winter"];
const WARM = ["spring", "summer"];
const COOL = ["autumn", "winter"];
const NOT_SUMMER = ["spring", "autumn", "winter"];

/** A Toronto wardrobe: four real seasons, a proper winter, an office, dinners and the odd wedding. Prices in CAD. */
const DEMO: Demo[] = [
  // ── Tops
  { slug: "white-oxford-shirt", art: { shape: "shirt", main: "#f4f3ee" }, name: "White oxford shirt", group: "top", category: "shirt", sub: "oxford", colors: [{ name: "white", hex: "#f4f3ee" }], pattern: "solid", fabric: "cotton", warmth: 2, formality: 3, seasons: ALL, occasions: ["work", "casual", "date"], fit: "slim", price: 69, wears: 14 },
  { slug: "white-poplin-shirt", art: { shape: "shirt", main: "#fbfbf8", second: "#e6e6e0" }, name: "White poplin dress shirt", group: "top", category: "shirt", sub: "spread collar", colors: [{ name: "white", hex: "#fbfbf8" }], pattern: "solid", fabric: "cotton poplin", warmth: 2, formality: 4, seasons: ALL, occasions: ["work", "formal", "wedding", "celebration"], fit: "slim", price: 98, wears: 5 },
  { slug: "blue-stripe-shirt", art: { shape: "shirt", main: "#e3ebf5", second: "#5476a8", motif: "stripe" }, name: "Blue bengal-stripe shirt", group: "top", category: "shirt", sub: "bengal stripe", colors: [{ name: "sky blue", hex: "#e3ebf5" }, { name: "cobalt", hex: "#5476a8" }], pattern: "stripe", fabric: "cotton", warmth: 2, formality: 3, seasons: ALL, occasions: ["work", "casual"], fit: "regular", price: 79, wears: 9 },
  { slug: "flannel-check-shirt", art: { shape: "shirt", main: "#7a2e2a", second: "#1f2326", accent: "#1f2326", motif: "check" }, name: "Red check flannel shirt", group: "top", category: "shirt", sub: "flannel", colors: [{ name: "brick red", hex: "#7a2e2a" }, { name: "black", hex: "#1f2326" }], pattern: "check", fabric: "cotton flannel", warmth: 3, formality: 2, seasons: COOL, occasions: ["casual", "outdoor", "travel"], fit: "regular", price: 75, wears: 8 },
  { slug: "navy-tee", art: { shape: "tshirt", main: "#1f2a44" }, name: "Navy crew tee", group: "top", category: "t-shirt", colors: [{ name: "navy", hex: "#1f2a44" }], pattern: "solid", fabric: "cotton", warmth: 2, formality: 1, seasons: ALL, occasions: ["casual", "lounge", "travel"], fit: "regular", price: 30, wears: 22 },
  { slug: "white-tee", art: { shape: "tshirt", main: "#f6f5f0" }, name: "Heavyweight white tee", group: "top", category: "t-shirt", colors: [{ name: "white", hex: "#f6f5f0" }], pattern: "solid", fabric: "cotton", warmth: 2, formality: 1, seasons: ALL, occasions: ["casual", "lounge"], fit: "oversized", price: 35, wears: 18, laundry: "laundry" },
  { slug: "olive-polo", art: { shape: "polo", main: "#5b6b3a" }, name: "Olive piqué polo", group: "top", category: "polo", colors: [{ name: "olive", hex: "#5b6b3a" }], pattern: "solid", fabric: "cotton piqué", warmth: 2, formality: 2, seasons: WARM, occasions: ["casual", "outdoor", "travel"], fit: "slim", price: 65, wears: 7 },
  { slug: "grey-crew-sweater", art: { shape: "sweater", main: "#9a9a96", motif: "knit" }, name: "Grey merino crew", group: "top", category: "merino knit", sub: "crew neck", colors: [{ name: "heather grey", hex: "#9a9a96" }], pattern: "textured", fabric: "merino wool", warmth: 4, formality: 3, seasons: NOT_SUMMER, occasions: ["work", "casual", "date"], fit: "regular", price: 120, wears: 11 },
  { slug: "cream-cable-knit", art: { shape: "sweater", main: "#ece4d2", motif: "cable" }, name: "Cream cable-knit sweater", group: "top", category: "sweater", sub: "cable knit", colors: [{ name: "cream", hex: "#ece4d2" }], pattern: "cable knit", fabric: "wool", warmth: 5, formality: 2, seasons: COOL, occasions: ["casual", "outdoor", "travel", "date"], fit: "relaxed", price: 165, wears: 9 },
  { slug: "black-turtleneck", art: { shape: "turtleneck", main: "#1e1e20", motif: "rib" }, name: "Black merino turtleneck", group: "top", category: "turtleneck", colors: [{ name: "black", hex: "#1e1e20" }], pattern: "solid", fabric: "merino wool", warmth: 4, formality: 3, seasons: COOL, occasions: ["work", "date", "party", "celebration"], fit: "slim", price: 110, wears: 12 },
  { slug: "charcoal-hoodie", art: { shape: "hoodie", main: "#3a3b3f" }, name: "Charcoal hoodie", group: "top", category: "hoodie", colors: [{ name: "charcoal", hex: "#3a3b3f" }], pattern: "solid", fabric: "cotton fleece", warmth: 4, formality: 1, seasons: NOT_SUMMER, occasions: ["lounge", "casual", "travel"], fit: "relaxed", price: 60, wears: 25 },
  // ── Outerwear
  { slug: "camel-overcoat", art: { shape: "coat", main: "#b48a5a" }, name: "Camel wool overcoat", group: "outerwear", category: "wool overcoat", sub: "double-breasted", colors: [{ name: "camel", hex: "#b48a5a" }], pattern: "solid", fabric: "wool", warmth: 4, formality: 4, seasons: COOL, occasions: ["work", "date", "formal", "wedding", "celebration"], fit: "tailored", price: 450, wears: 16 },
  { slug: "black-down-parka", art: { shape: "parka", main: "#26282b", second: "#d9d3c7" }, name: "Black down parka", group: "outerwear", category: "parka", sub: "hooded", colors: [{ name: "black", hex: "#26282b" }], pattern: "solid", fabric: "nylon, down fill", warmth: 5, formality: 2, seasons: ["winter"], occasions: ["casual", "work", "outdoor", "travel"], fit: "regular", price: 650, wears: 30 },
  { slug: "navy-puffer", art: { shape: "puffer", main: "#24324f" }, name: "Navy packable puffer", group: "outerwear", category: "puffer", colors: [{ name: "navy", hex: "#24324f" }], pattern: "solid", fabric: "nylon", warmth: 4, formality: 1, seasons: ["autumn", "winter", "spring"], occasions: ["casual", "travel", "outdoor"], fit: "regular", price: 180, wears: 14 },
  { slug: "olive-rain-shell", art: { shape: "rainshell", main: "#4f5a3c" }, name: "Olive rain shell", group: "outerwear", category: "rain shell", sub: "hooded", colors: [{ name: "olive", hex: "#4f5a3c" }], pattern: "solid", fabric: "waterproof nylon", warmth: 2, formality: 2, seasons: ["spring", "autumn"], occasions: ["casual", "travel", "outdoor"], fit: "regular", price: 220, wears: 10 },
  { slug: "indigo-chore-jacket", art: { shape: "jacket", main: "#2f416b", motif: "denim" }, name: "Indigo chore jacket", group: "outerwear", category: "jacket", sub: "chore", colors: [{ name: "indigo", hex: "#2f416b" }], pattern: "solid", fabric: "cotton twill", warmth: 3, formality: 2, seasons: ["spring", "autumn"], occasions: ["casual", "date", "travel"], fit: "relaxed", price: 140, wears: 9 },
  { slug: "navy-suit-jacket", art: { shape: "blazer", main: "#1d2840" }, name: "Navy wool suit jacket", group: "outerwear", category: "blazer", sub: "single-breasted", colors: [{ name: "navy", hex: "#1d2840" }], pattern: "solid", fabric: "wool", warmth: 3, formality: 5, seasons: ALL, occasions: ["work", "formal", "wedding", "celebration"], fit: "tailored", price: 420, set: "demo_set_suit", wears: 6 },
  { slug: "grey-flannel-blazer", art: { shape: "blazer", main: "#77787a", motif: "knit" }, name: "Grey flannel blazer", group: "outerwear", category: "blazer", sub: "unstructured", colors: [{ name: "mid grey", hex: "#77787a" }], pattern: "textured", fabric: "wool flannel", warmth: 3, formality: 4, seasons: NOT_SUMMER, occasions: ["work", "date", "party"], fit: "regular", price: 260, wears: 7 },
  { slug: "oatmeal-cardigan", art: { shape: "cardigan", main: "#cdbfa3", motif: "knit" }, name: "Oatmeal wool cardigan", group: "outerwear", category: "cardigan", colors: [{ name: "oatmeal", hex: "#cdbfa3" }], pattern: "textured", fabric: "lambswool", warmth: 3, formality: 2, seasons: NOT_SUMMER, occasions: ["casual", "work", "lounge"], fit: "regular", price: 130, wears: 13 },
  // ── Bottoms
  { slug: "dark-denim", art: { shape: "jeans", main: "#22304f", accent: "#c98b3a", motif: "denim" }, name: "Dark rinse straight jeans", group: "bottom", category: "jeans", sub: "straight", colors: [{ name: "dark indigo", hex: "#22304f" }], pattern: "solid", fabric: "denim", warmth: 3, formality: 2, seasons: ALL, occasions: ["casual", "date", "travel"], fit: "straight", price: 110, wears: 30 },
  { slug: "black-jeans", art: { shape: "jeans", main: "#232325", accent: "#7d7d7d", motif: "denim" }, name: "Black slim jeans", group: "bottom", category: "jeans", sub: "slim", colors: [{ name: "black", hex: "#232325" }], pattern: "solid", fabric: "denim", warmth: 3, formality: 2, seasons: ALL, occasions: ["casual", "party", "date"], fit: "slim", price: 79, wears: 16 },
  { slug: "beige-chinos", art: { shape: "trousers", main: "#cdb895" }, name: "Stone chinos", group: "bottom", category: "chinos", colors: [{ name: "stone", hex: "#cdb895" }], pattern: "solid", fabric: "cotton twill", warmth: 2, formality: 3, seasons: ["spring", "summer", "autumn"], occasions: ["work", "casual", "date"], fit: "slim", price: 89, wears: 12 },
  { slug: "charcoal-trousers", art: { shape: "trousers", main: "#45474b" }, name: "Charcoal tailored trousers", group: "bottom", category: "trousers", sub: "pleated", colors: [{ name: "charcoal", hex: "#45474b" }], pattern: "solid", fabric: "wool", warmth: 3, formality: 4, seasons: NOT_SUMMER, occasions: ["work", "formal", "date"], fit: "tailored", price: 160, wears: 10 },
  { slug: "navy-suit-trousers", art: { shape: "trousers", main: "#1d2840" }, name: "Navy wool suit trousers", group: "bottom", category: "trousers", sub: "flat front", colors: [{ name: "navy", hex: "#1d2840" }], pattern: "solid", fabric: "wool", warmth: 3, formality: 5, seasons: ALL, occasions: ["work", "formal", "wedding", "celebration"], fit: "tailored", price: 220, set: "demo_set_suit", wears: 6 },
  { slug: "khaki-shorts", art: { shape: "shorts", main: "#b9a77c" }, name: "Khaki chino shorts", group: "bottom", category: "shorts", colors: [{ name: "khaki", hex: "#b9a77c" }], pattern: "solid", fabric: "cotton", warmth: 1, formality: 1, seasons: ["summer"], occasions: ["casual", "travel", "outdoor"], fit: "regular", price: 45, wears: 4 },
  { slug: "camel-midi-skirt", art: { shape: "skirt", main: "#a97c50" }, name: "Camel wool midi skirt", group: "bottom", category: "skirt", sub: "a-line", colors: [{ name: "camel", hex: "#a97c50" }], pattern: "solid", fabric: "wool", warmth: 3, formality: 3, seasons: NOT_SUMMER, occasions: ["work", "date", "celebration"], fit: "regular", price: 140, wears: 3 },
  // ── One-pieces
  { slug: "black-dress", art: { shape: "dress", main: "#1a1a1a" }, name: "Black slip midi dress", group: "one_piece", category: "dress", sub: "slip", colors: [{ name: "black", hex: "#1a1a1a" }], pattern: "solid", fabric: "satin", warmth: 1, formality: 4, seasons: ["spring", "summer", "autumn"], occasions: ["party", "date", "formal", "wedding"], fit: "regular", price: 120, wears: 2 },
  { slug: "forest-knit-dress", art: { shape: "dress", main: "#2f4a3a", motif: "rib" }, name: "Forest green knit dress", group: "one_piece", category: "dress", sub: "knit midi", colors: [{ name: "forest green", hex: "#2f4a3a" }], pattern: "textured", fabric: "merino blend", warmth: 3, formality: 3, seasons: COOL, occasions: ["work", "date", "celebration"], fit: "regular", price: 175, wears: 4 },
  // ── Footwear
  { slug: "white-sneakers", art: { shape: "sneakers", main: "#f2f2ee", second: "#e2e1da", accent: "#0f6b4f" }, name: "White leather sneakers", group: "footwear", category: "sneakers", colors: [{ name: "white", hex: "#f2f2ee" }, { name: "green", hex: "#0f6b4f" }], pattern: "solid", fabric: "leather", warmth: 2, formality: 2, seasons: ["spring", "summer", "autumn"], occasions: ["casual", "travel", "date"], price: 129, wears: 40 },
  { slug: "brown-chelsea-boots", art: { shape: "boots", main: "#4a3222" }, name: "Brown chelsea boots", group: "footwear", category: "chelsea boots", colors: [{ name: "dark brown", hex: "#4a3222" }], pattern: "solid", fabric: "leather", warmth: 4, formality: 3, seasons: NOT_SUMMER, occasions: ["casual", "work", "date", "party"], price: 240, wears: 20 },
  { slug: "black-winter-boots", art: { shape: "winterboots", main: "#2a2a2c", accent: "#b9a77c" }, name: "Black waterproof winter boots", group: "footwear", category: "winter boots", sub: "lace-up", colors: [{ name: "black", hex: "#2a2a2c" }], pattern: "solid", fabric: "waterproof leather", warmth: 5, formality: 2, seasons: ["winter"], occasions: ["casual", "work", "outdoor", "travel"], price: 260, wears: 26 },
  { slug: "tan-loafers", art: { shape: "loafers", main: "#a0663a" }, name: "Tan suede loafers", group: "footwear", category: "loafers", sub: "penny", colors: [{ name: "tan", hex: "#a0663a" }], pattern: "solid", fabric: "suede", warmth: 2, formality: 3, seasons: ["spring", "summer", "autumn"], occasions: ["work", "date", "casual"], price: 180, wears: 15 },
  { slug: "black-oxfords", art: { shape: "loafers", main: "#1c1b1b" }, name: "Black leather oxfords", group: "footwear", category: "oxfords", sub: "cap toe", colors: [{ name: "black", hex: "#1c1b1b" }], pattern: "solid", fabric: "leather", warmth: 2, formality: 5, seasons: ALL, occasions: ["formal", "wedding", "work", "celebration"], price: 280, wears: 6 },
  { slug: "grey-running-shoes", art: { shape: "sneakers", main: "#8d9196", second: "#e8e8e4", accent: "#e2552b" }, name: "Grey running shoes", group: "footwear", category: "sneakers", sub: "running", colors: [{ name: "grey", hex: "#8d9196" }], pattern: "solid", fabric: "mesh", warmth: 2, formality: 1, seasons: ALL, occasions: ["gym", "casual", "travel"], price: 170, wears: 35 },
  // ── Winter accessories, watches, bags
  { slug: "charcoal-beanie", art: { shape: "beanie", main: "#45474b" }, name: "Charcoal rib beanie", group: "accessory", category: "beanie", colors: [{ name: "charcoal", hex: "#45474b" }], pattern: "solid", fabric: "merino wool", warmth: 5, formality: 1, seasons: COOL, occasions: ["casual", "outdoor", "travel"], statement: 1, price: 35, wears: 28 },
  { slug: "grey-check-scarf", art: { shape: "scarf", main: "#8e8f8c", second: "#5b5e63", accent: "#2b2d30", motif: "check" }, name: "Grey check wool scarf", group: "accessory", category: "scarf", colors: [{ name: "grey", hex: "#8e8f8c" }], pattern: "check", fabric: "lambswool", warmth: 5, formality: 3, seasons: COOL, occasions: ["casual", "work", "date"], statement: 2, price: 80, wears: 22 },
  { slug: "brown-leather-gloves", art: { shape: "gloves", main: "#5a3a22" }, name: "Brown leather gloves", group: "accessory", category: "gloves", sub: "cashmere lined", colors: [{ name: "brown", hex: "#5a3a22" }], pattern: "solid", fabric: "leather", warmth: 5, formality: 3, seasons: ["winter"], occasions: ["work", "casual", "date"], statement: 1, price: 70, wears: 18 },
  { slug: "brown-leather-belt", art: { shape: "belt", main: "#5a3a22", accent: "#b9bcc0" }, name: "Brown leather belt", group: "accessory", category: "belt", colors: [{ name: "brown", hex: "#5a3a22" }], pattern: "solid", fabric: "leather", warmth: 3, formality: 3, seasons: ALL, occasions: ["work", "casual"], metal: "silver", statement: 1, price: 75, wears: 35 },
  { slug: "steel-aviators", art: { shape: "sunglasses", main: "#2b2b2b", accent: "#a9adb2" }, name: "Steel aviators", group: "accessory", category: "sunglasses", sub: "aviator", colors: [{ name: "steel", hex: "#a9adb2" }], pattern: "solid", fabric: "metal", warmth: 3, formality: 2, seasons: WARM, occasions: ["casual", "travel", "outdoor"], metal: "silver", statement: 2, price: 160, wears: 12 },
  { slug: "steel-watch", art: { shape: "watch", main: "#9aa0a6", second: "#f5f3ee", accent: "#bfc3c7" }, name: "Steel field watch", group: "watch", category: "watch", sub: "field", colors: [{ name: "steel", hex: "#9aa0a6" }], pattern: "solid", fabric: "stainless steel", warmth: 3, formality: 3, seasons: ALL, occasions: ["work", "casual", "travel"], metal: "silver", statement: 2, price: 249, wears: 60 },
  { slug: "black-dress-watch", art: { shape: "watch", main: "#1f1f21", second: "#f3f1ec", accent: "#b9bcc0" }, name: "Black leather dress watch", group: "watch", category: "watch", sub: "dress", colors: [{ name: "black", hex: "#1f1f21" }, { name: "silver", hex: "#b9bcc0" }], pattern: "solid", fabric: "leather", warmth: 3, formality: 5, seasons: ALL, occasions: ["formal", "wedding", "date", "celebration"], metal: "silver", statement: 2, price: 395, wears: 9 },
  { slug: "canvas-tote", art: { shape: "tote", main: "#d8cbb0" }, name: "Natural canvas tote", group: "bag", category: "tote", colors: [{ name: "natural", hex: "#d8cbb0" }], pattern: "solid", fabric: "canvas", warmth: 3, formality: 1, seasons: ALL, occasions: ["casual", "travel", "work"], statement: 1, price: 30, wears: 28 },
  { slug: "black-backpack", art: { shape: "backpack", main: "#2a2b2d" }, name: "Black waxed-canvas backpack", group: "bag", category: "backpack", colors: [{ name: "black", hex: "#2a2b2d" }], pattern: "solid", fabric: "waxed canvas", warmth: 3, formality: 2, seasons: ALL, occasions: ["work", "travel", "casual"], statement: 1, price: 150, wears: 45 },
  // ── Activewear
  { slug: "black-running-tee", art: { shape: "tshirt", main: "#202124" }, name: "Black running tee", group: "activewear", category: "running tee", colors: [{ name: "black", hex: "#202124" }], pattern: "solid", fabric: "polyester", warmth: 1, formality: 1, seasons: ALL, occasions: ["gym"], fit: "regular", price: 45, wears: 20 },
  { slug: "black-training-joggers", art: { shape: "joggers", main: "#2b2c2f" }, name: "Black training joggers", group: "activewear", category: "track pants", sub: "joggers", colors: [{ name: "black", hex: "#2b2c2f" }], pattern: "solid", fabric: "technical knit", warmth: 2, formality: 1, seasons: ALL, occasions: ["gym", "lounge"], fit: "slim", price: 88, wears: 18 },
];

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

type Db = ReturnType<typeof drizzle<typeof schema>>;

/** Local YYYY-MM-DD, `days` from today. */
function dayFromToday(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Local epoch ms for `days` from today at hh:mm. */
function at(days: number, hh: number, mm = 0): number {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hh, mm, 0, 0);
  return d.getTime();
}

/**
 * Optional demo plans: a calendar with neutral events over the next ten days and a weekend in Montreal.
 * The calendar's link points nowhere real, so a sync attempt fails quietly and leaves these events in place.
 */
function seedPlans(db: Db, userId: string) {
  const calendarId = `demo_${userId}_calendar`;
  db.insert(schema.calendars)
    .values({ id: calendarId, userId, label: "Demo calendar", icsUrl: "https://calendar.example.com/demo/basic.ics", lastSyncedAt: Date.now() })
    .onConflictDoUpdate({ target: schema.calendars.id, set: { label: "Demo calendar", lastSyncedAt: Date.now(), lastError: null } })
    .run();
  const H = 3_600_000;
  const events: { key: string; title: string; location?: string; start: number; hours: number; occasion: string; attendees?: string[]; allDay?: boolean }[] = [
    { key: "team-review", title: "Team review", location: "King St W office", start: at(0, 10), hours: 1, occasion: "office", attendees: ["Sam Lee", "Maya Chen"] },
    { key: "dinner-sam", title: "Dinner with Sam", location: "Ossington Ave", start: at(1, 19, 30), hours: 2, occasion: "date", attendees: ["Sam Lee"] },
    { key: "client-pitch", title: "Client presentation", location: "Bay St", start: at(2, 14), hours: 1.5, occasion: "office", attendees: ["Maya Chen"] },
    { key: "climbing", title: "Climbing gym", start: at(3, 18), hours: 1.5, occasion: "gym" },
    { key: "wedding", title: "Alex and Jordan's wedding", location: "Distillery District", start: at(5, 15), hours: 7, occasion: "wedding", attendees: ["Alex Martin", "Jordan Park", "Sam Lee"] },
    { key: "brunch", title: "Brunch with Chris and Tom", location: "Queen St E", start: at(6, 11), hours: 2, occasion: "casual" },
    { key: "drinks", title: "Drinks for Maya's birthday", location: "Dundas West", start: at(8, 20), hours: 3, occasion: "party", attendees: ["Maya Chen"] },
  ];
  db.transaction((tx) => {
    for (const e of events) {
      const row = {
        id: `${calendarId}:${e.key}`,
        userId,
        calendarId,
        title: e.title,
        location: e.location ?? null,
        startsAt: e.start,
        endsAt: e.start + e.hours * H,
        allDay: e.allDay ?? false,
        attendees: e.attendees ?? [],
        occasion: e.occasion,
      };
      tx.insert(schema.calendarEvents).values(row).onConflictDoUpdate({ target: schema.calendarEvents.id, set: row }).run();
    }
  });
  const tripId = `demo_${userId}_trip_montreal`;
  const trip = {
    destination: { name: "Montreal, Quebec", lat: 45.5019, lon: -73.5674 },
    startDate: dayFromToday(11),
    endDate: dayFromToday(13),
    occasions: ["casual", "date"],
  };
  db.insert(schema.trips).values({ id: tripId, userId, ...trip }).onConflictDoUpdate({ target: schema.trips.id, set: trip }).run();
  console.log(`Demo plans ready: ${events.length} calendar events and a weekend in Montreal.`);
}

function main() {
  const dataDir = path.resolve(process.env.ATELIER_DATA_DIR ?? "./data");
  fs.mkdirSync(dataDir, { recursive: true });
  const sqlite = new Database(path.join(dataDir, "atelier.db"));
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  const hasItems = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='items'").get();
  if (!hasItems) {
    console.error("The items table doesn't exist yet. Run `npx drizzle-kit push` first.");
    process.exit(1);
  }
  const db = drizzle(sqlite, { schema });
  const userId = arg("user") ?? process.env.ATELIER_SEED_USER ?? "dev-user";

  if (process.argv.includes("--remove")) {
    const r = db.delete(schema.items).where(and(eq(schema.items.userId, userId), like(schema.items.id, "demo_%"))).run();
    console.log(`Removed ${r.changes} demo items for ${userId}.`);
    return;
  }

  // Same shape as the temporary dev user created by requireUser().
  if (!db.select().from(schema.users).where(eq(schema.users.id, userId)).get()) {
    db.insert(schema.users).values({ id: userId, email: userId === "dev-user" ? "dev@localhost" : `${userId}@demo.local`, displayName: "You" }).run();
    db.insert(schema.profiles).values({ userId }).onConflictDoNothing().run();
  }

  // 0) Prune demo rows from an older demo set (and the looks / pair scores that point at them).
  const keep = new Set(DEMO.map((d) => `demo_${userId}_${d.slug}`));
  const stale = db
    .select({ id: schema.items.id })
    .from(schema.items)
    .where(and(eq(schema.items.userId, userId), like(schema.items.id, "demo_%")))
    .all()
    .map((r) => r.id)
    .filter((id) => !keep.has(id));
  if (stale.length) {
    const gone = new Set(stale);
    db.transaction((tx) => {
      for (const id of stale) tx.delete(schema.items).where(and(eq(schema.items.userId, userId), eq(schema.items.id, id))).run();
      const looks = tx.select({ id: schema.looks.id, itemIds: schema.looks.itemIds }).from(schema.looks).where(eq(schema.looks.userId, userId)).all();
      for (const l of looks) if (l.itemIds.some((i) => gone.has(i))) tx.delete(schema.looks).where(eq(schema.looks.id, l.id)).run();
      const pairs = tx.select({ a: schema.pairScores.a, b: schema.pairScores.b }).from(schema.pairScores).where(eq(schema.pairScores.userId, userId)).all();
      for (const p of pairs) {
        if (gone.has(p.a) || gone.has(p.b)) {
          tx.delete(schema.pairScores).where(and(eq(schema.pairScores.userId, userId), eq(schema.pairScores.a, p.a), eq(schema.pairScores.b, p.b))).run();
        }
      }
    });
    console.log(`Removed ${stale.length} demo items from an older demo set.`);
  }

  // 1) Illustrations
  const outDir = path.resolve("public/demo/wardrobe");
  fs.mkdirSync(outDir, { recursive: true });
  for (const d of DEMO) fs.writeFileSync(path.join(outDir, `${d.slug}.svg`), garmentSvg(d.art));

  // 2) Rows (stable ids → idempotent upsert that preserves wear history)
  const now = Date.now();
  const DAY = 86_400_000;
  db.transaction((tx) => {
    DEMO.forEach((d, i) => {
      const id = `demo_${userId}_${d.slug}`;
      const image = `/demo/wardrobe/${d.slug}.svg`;
      const tags = {
        status: "owned" as const,
        name: d.name,
        categoryGroup: d.group,
        category: d.category,
        subcategory: d.sub ?? null,
        colors: d.colors,
        pattern: d.pattern ?? null,
        fabric: d.fabric ?? null,
        warmth: d.warmth,
        formality: d.formality,
        seasons: d.seasons,
        occasions: d.occasions,
        fit: d.fit ?? null,
        brand: d.brand ?? null,
        price: d.price ?? null,
        currency: d.currency ?? "CAD",
        embellishment: d.embellishment ?? [],
        setId: d.set ? `${d.set}_${userId}` : null,
        metalTone: d.metal ?? null,
        statementLevel: d.statement ?? null,
        originalImage: image,
        cutoutImage: image,
        condition: "good",
      };
      tx.insert(schema.items)
        .values({
          id,
          userId,
          ...tags,
          laundry: d.laundry ?? "clean",
          wearCount: d.wears ?? 0,
          wornAt: d.wears ? now - ((i * 3) % 40) * DAY : null,
          purchasedAt: now - (60 + i * 17) * DAY,
          createdAt: now - i * 60_000, // stable-ish ordering: first in list = newest
        })
        .onConflictDoUpdate({ target: schema.items.id, set: { ...tags, userId: sql`${schema.items.userId}` } })
        .run();
    });
  });

  if (process.argv.includes("--plans")) seedPlans(db, userId);

  const count = db.select({ n: sql<number>`count(*)` }).from(schema.items).where(and(eq(schema.items.userId, userId), like(schema.items.id, "demo_%"))).get();
  console.log(`Demo wardrobe ready: ${count?.n ?? 0} items for "${userId}", ${DEMO.length} illustrations in public/demo/wardrobe/.`);
}

main();
