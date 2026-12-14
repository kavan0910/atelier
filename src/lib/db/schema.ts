/**
 * Atelier data model. Every user-owned row carries `userId` so the app stays product-ready.
 * JSON columns use `text({ mode: "json" })` and are typed with `$type<>()`.
 * Timestamps are unix epoch milliseconds.
 */
import { sqliteTable, text, integer, real, index, uniqueIndex, primaryKey } from "drizzle-orm/sqlite-core";

const id = () => text("id").primaryKey();
const userId = () => text("user_id").notNull().references(() => users.id, { onDelete: "cascade" });
const createdAt = () => integer("created_at").notNull().$defaultFn(() => Date.now());

// ---------- auth ----------
export const users = sqliteTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  displayName: text("display_name").notNull(),
  passwordHash: text("password_hash"), // scrypt "salt:hash"; null if passkey-only
  createdAt: createdAt(),
});

/**
 * One-time invite codes the owner makes so a friend can create an account. Only a hash of the code is stored. A
 * code works until `expires_at`; entering it on the sign-up page claims it for that browser (`claim_hash`, a hash of
 * a cookie token) for a short while to finish the form, and creating the account uses it up (`used_at`, `used_by`).
 */
export const inviteCodes = sqliteTable(
  "invite_codes",
  {
    id: id(),
    codeHash: text("code_hash").notNull().unique(),
    hint: text("hint").notNull(), // last two characters, so the owner can tell codes apart
    // Not userId(): that helper names the column "user_id", but the table is created as `created_by` (lib/auth/ddl.ts).
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    expiresAt: integer("expires_at").notNull(),
    claimHash: text("claim_hash"),
    claimExpiresAt: integer("claim_expires_at"),
    usedAt: integer("used_at"),
    usedBy: text("used_by").references(() => users.id, { onDelete: "set null" }),
    revokedAt: integer("revoked_at"),
  },
  (t) => [index("invite_codes_created").on(t.createdAt)],
);

/** Temporary logins the owner made: the account (and its data) is deleted once `expires_at` passes. */
export const tempAccounts = sqliteTable(
  "temp_accounts",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    createdBy: text("created_by"),
    createdAt: createdAt(),
    expiresAt: integer("expires_at").notNull(),
  },
  (t) => [index("temp_accounts_expires").on(t.expiresAt)],
);

/**
 * A person's own AI provider keys (Me → AI). Encrypted at rest (AES-256-GCM, lib/ai/key-crypto.ts); only the last
 * four characters are kept in the clear so the person can tell which key is saved. Used only for that account.
 */
export const userApiKeys = sqliteTable(
  "user_api_keys",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").$type<"anthropic" | "gemini" | "fashn">().notNull(),
    secret: text("secret").notNull(),
    hint: text("hint").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.provider] })],
);

export const passkeys = sqliteTable("passkeys", {
  id: text("id").primaryKey(), // credential id (base64url)
  userId: userId(),
  publicKey: text("public_key").notNull(), // base64url
  counter: integer("counter").notNull().default(0),
  transports: text("transports", { mode: "json" }).$type<string[]>(),
  createdAt: createdAt(),
});

export const sessions = sqliteTable("sessions", {
  id: id(), // random token hash
  userId: userId(),
  expiresAt: integer("expires_at").notNull(),
  createdAt: createdAt(),
});

// ---------- profile & avatar ----------
export type Measurements = {
  heightCm?: number;
  weightKg?: number;
  chestCm?: number; // chest / bust
  waistCm?: number;
  hipsCm?: number;
  shoulderCm?: number;
  inseamCm?: number;
  armCm?: number;
  neckCm?: number;
  thighCm?: number;
};

export type BodyFrame = "masculine" | "feminine" | "neutral";

export type Settings = {
  homeCity?: { name: string; lat: number; lon: number };
  /** Today's weather location: a picked city, or the device's location with the last place found (see weather/location-pref). */
  todayLocation?: { mode: "place"; place: { name: string; lat: number; lon: number } } | { mode: "device"; last: { name: string; lat: number; lon: number } | null };
  budgets?: { INR?: number; CAD?: number }; // monthly, per currency
  budgetMode?: "separate" | "converted";
  /** Currency for the single budget in "converted" mode (default CAD). */
  homeCurrency?: string;
  autoCleanAfterDays?: number | null; // null = manual "mark clean" only
  lowPowerMode?: boolean;
  cooldownOverrides?: Partial<Record<CategoryGroup, number>>;
  /** AI provider preference when both keys are configured. "auto" = env default. */
  aiProvider?: "auto" | "anthropic" | "gemini";
  /** Try-on engine preference. "auto" = first configured. */
  tryOnProvider?: "auto" | "gemini" | "fashn";
  /** Morning outfit push: local time "HH:MM" and IANA timezone; null/absent = off. */
  morningPush?: { time: string; timezone: string } | null;
  /** Deal rule: minimum % drop that counts as a deal (default 15). */
  dealDropPercent?: number;
  /** Which department store picks search: men's, women's or both. Absent = follow bodyFrame (neutral = both). */
  shopDepartment?: "men" | "women" | "all";
  /** Perfumes you own (Shop → Fragrance): scent family, seasons and time of day, for daily picks and buying advice. */
  fragrances?: import("@/lib/fragrance/core").FragranceEntry[];
  /** Me → Settings → Fragrance & caps: a monthly perfume budget and the most per cap (per bottle lives in fragrancePrefs.maxPrice). */
  fragranceMonthly?: number;
  capsMaxPrice?: number;
  /** Most per designer bottle (Dior, Chanel, YSL…), which cost more than the everyday per-bottle limit. */
  designerMaxPrice?: number;
  /** Perfume taste and budget (dupes, crowd-pleasers…), for "perfumes to try" and Shop fragrance picks. */
  fragrancePrefs?: import("@/lib/fragrance/prefs").FragrancePrefs;
  /** Shop extras: stores (by domain) that are fragrance or caps sites rather than clothing stores. */
  extraStores?: Record<string, "fragrance" | "caps">;
  /** The starter fragrance and caps sites were added once (removing them later doesn't bring them back). */
  extrasSeeded?: boolean;
  /** "What are you looking for?" in the owner's words ("a few t-shirts"): store picks put it first. Absent = no request. */
  shopIntent?: string;
  /** Suggest Indian wear (kurtas, sarees…) and Indian stores. Default off; owning 2+ ethnic pieces also turns it on. */
  includeIndianWear?: boolean;
  /**
   * Turning portrait quality. "economy" (default): front at 1K, other angles on the cheaper image model, right
   * side mirrored from the left, 2K only when you zoom in. "best": every angle rendered at 2K on the portrait model.
   * Absent = ATELIER_PORTRAIT_QUALITY or economy.
   */
  portraitQuality?: "economy" | "best";
  /**
   * Make NEW image renders: portrait angles and "See it on me" try-ons (the paid image model). Off by default: renders
   * that already exist are still shown, but nothing new is generated (and try-on is disabled) until this is turned on.
   */
  portraitRenders?: boolean;
};

export const profiles = sqliteTable("profiles", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  bodyFrame: text("body_frame").$type<BodyFrame>().notNull().default("neutral"),
  measurements: text("measurements", { mode: "json" }).$type<Measurements>().notNull().default({}),
  skinTone: text("skin_tone"), // hex
  hairColor: text("hair_color"), // hex
  hairStyle: text("hair_style"),
  /** Relative paths inside ATELIER_DATA_DIR. */
  bodyPhotos: text("body_photos", { mode: "json" }).$type<{ front?: string; side?: string; back?: string }>().notNull().default({}),
  facePhotos: text("face_photos", { mode: "json" }).$type<string[]>().notNull().default([]),
  tasteProfile: text("taste_profile").notNull().default(""), // LLM-maintained prose summary
  styleQuiz: text("style_quiz", { mode: "json" }).$type<{ lookId: string; liked: boolean }[]>().notNull().default([]),
  onboardingStep: integer("onboarding_step").notNull().default(0), // 0..6, 6 = done
  settings: text("settings", { mode: "json" }).$type<Settings>().notNull().default({}),
  updatedAt: integer("updated_at").notNull().$defaultFn(() => Date.now()),
});

// ---------- wardrobe ----------
export const CATEGORY_GROUPS = [
  "top", "bottom", "one_piece", "outerwear", "ethnic_top", "ethnic_bottom", "ethnic_set",
  "drape", "footwear", "accessory", "jewellery", "watch", "bag", "activewear",
] as const;
export type CategoryGroup = (typeof CATEGORY_GROUPS)[number];

export type Color = { name: string; hex: string };
export type LaundryState = "clean" | "worn" | "laundry";
export type ItemStatus = "pending_review" | "owned" | "wishlist" | "archived";

export const items = sqliteTable(
  "items",
  {
    id: id(),
    userId: userId(),
    status: text("status").$type<ItemStatus>().notNull().default("pending_review"),
    name: text("name").notNull().default(""),
    categoryGroup: text("category_group").$type<CategoryGroup>().notNull(),
    category: text("category").notNull(), // e.g. "shirt", "kurta", "sherwani", "sneakers"
    subcategory: text("subcategory"), // e.g. "oxford", "nehru collar"
    colors: text("colors", { mode: "json" }).$type<Color[]>().notNull().default([]),
    pattern: text("pattern"), // solid, stripe, check, floral, paisley, ...
    fabric: text("fabric"),
    warmth: integer("warmth").notNull().default(3), // 1 (very light) .. 5 (very warm)
    formality: integer("formality").notNull().default(3), // 1 (loungewear) .. 5 (black tie / wedding)
    seasons: text("seasons", { mode: "json" }).$type<string[]>().notNull().default([]),
    occasions: text("occasions", { mode: "json" }).$type<string[]>().notNull().default([]),
    fit: text("fit"),
    brand: text("brand"),
    price: real("price"),
    currency: text("currency").$type<"INR" | "CAD" | string>(),
    purchasedAt: integer("purchased_at"),
    condition: text("condition"),
    embellishment: text("embellishment", { mode: "json" }).$type<string[]>().notNull().default([]),
    setId: text("set_id"), // groups kurta + churidar + dupatta etc.
    metalTone: text("metal_tone"), // gold | silver | rose_gold | mixed
    statementLevel: integer("statement_level"), // 1..5 for accessories
    laundry: text("laundry").$type<LaundryState>().notNull().default("clean"),
    wornAt: integer("worn_at"), // last worn
    wearCount: integer("wear_count").notNull().default(0),
    cooldownDays: integer("cooldown_days"), // null = use category default
    /** Relative paths inside ATELIER_DATA_DIR (or /demo/... for demo items). */
    originalImage: text("original_image"),
    cutoutImage: text("cutout_image"), // transparent PNG
    sourceUrl: text("source_url"), // product link
    targetPrice: real("target_price"), // wishlist: alert when price <= this
    lastPrice: real("last_price"), // wishlist: latest tracked price (in `currency`)
    lastCheckedAt: integer("last_checked_at"),
    priceTracking: integer("price_tracking", { mode: "boolean" }).notNull().default(true),
    notes: text("notes"),
    aiConfidence: real("ai_confidence"),
    createdAt: createdAt(),
  },
  (t) => [index("items_user_status").on(t.userId, t.status)],
);

// ---------- looks & feedback ----------
export type LookTier = "safe" | "elevated" | "wildcard";

export type RecommendationContext = {
  date: string; // YYYY-MM-DD
  occasion: string;
  location?: { name: string; lat: number; lon: number };
  weather?: { tempC: number; feelsLikeC: number; minC: number; maxC: number; precipitationProb: number; code: number; isDay: boolean; windKph: number };
  /** A quick draft (heuristic, instant) shown while the AI looks for this occasion are composed. */
  draft?: boolean;
};

export const looks = sqliteTable("looks", {
  id: id(),
  userId: userId(),
  tier: text("tier").$type<LookTier>().notNull(),
  itemIds: text("item_ids", { mode: "json" }).$type<string[]>().notNull(),
  reason: text("reason").notNull(),
  context: text("context", { mode: "json" }).$type<RecommendationContext>().notNull(),
  batchId: text("batch_id").notNull(), // the 3 looks generated together
  createdAt: createdAt(),
});

export const wears = sqliteTable("wears", {
  id: id(),
  userId: userId(),
  lookId: text("look_id").references(() => looks.id, { onDelete: "set null" }),
  itemIds: text("item_ids", { mode: "json" }).$type<string[]>().notNull(),
  occasion: text("occasion"),
  calendarEventId: text("calendar_event_id"),
  attendees: text("attendees", { mode: "json" }).$type<string[]>().notNull().default([]), // seen-by (Phase 3)
  wornOn: text("worn_on").notNull(), // YYYY-MM-DD
  createdAt: createdAt(),
});

export const feedback = sqliteTable("feedback", {
  id: id(),
  userId: userId(),
  lookId: text("look_id").references(() => looks.id, { onDelete: "cascade" }),
  kind: text("kind").$type<"up" | "down" | "skip" | "wore">().notNull(),
  reason: text("reason"),
  createdAt: createdAt(),
});

/** Learned affinity between two items (ordered a < b). */
export const pairScores = sqliteTable(
  "pair_scores",
  {
    userId: userId(),
    a: text("a").notNull(),
    b: text("b").notNull(),
    score: real("score").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.a, t.b] })],
);

// ---------- later phases (tables reserved now to avoid churn) ----------
export const calendars = sqliteTable("calendars", {
  id: id(),
  userId: userId(),
  label: text("label").notNull(),
  icsUrl: text("ics_url").notNull(),
  lastSyncedAt: integer("last_synced_at"),
  lastError: text("last_error"),
  createdAt: createdAt(),
});

/** Cached calendar events (from iCal), with the occasion we inferred. */
export const calendarEvents = sqliteTable(
  "calendar_events",
  {
    id: id(), // `${calendarId}:${uid}:${startMs}`
    userId: userId(),
    calendarId: text("calendar_id").notNull().references(() => calendars.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    location: text("location"),
    startsAt: integer("starts_at").notNull(),
    endsAt: integer("ends_at").notNull(),
    allDay: integer("all_day", { mode: "boolean" }).notNull().default(false),
    attendees: text("attendees", { mode: "json" }).$type<string[]>().notNull().default([]),
    occasion: text("occasion"), // inferred: office | date | wedding | ...
    occasionOverride: text("occasion_override"), // set by the user
  },
  (t) => [index("cal_events_user_start").on(t.userId, t.startsAt)],
);

export const trips = sqliteTable("trips", {
  id: id(),
  userId: userId(),
  destination: text("destination", { mode: "json" }).$type<{ name: string; lat: number; lon: number }>().notNull(),
  startDate: text("start_date").notNull(), // YYYY-MM-DD
  endDate: text("end_date").notNull(),
  occasions: text("occasions", { mode: "json" }).$type<string[]>().notNull().default([]),
  /** Generated capsule: item ids + per-day outfits. */
  plan: text("plan", { mode: "json" }).$type<{ itemIds: string[]; days: { date: string; occasion: string; itemIds: string[]; note?: string }[]; notes?: string } | null>(),
  packed: text("packed", { mode: "json" }).$type<string[]>().notNull().default([]),
  createdAt: createdAt(),
});

export const pushSubscriptions = sqliteTable("push_subscriptions", {
  endpoint: text("endpoint").primaryKey(),
  userId: userId(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  userAgent: text("user_agent"),
  createdAt: createdAt(),
});

/** In-app notification log (deal alerts, morning looks) — also what push sends. */
export const notifications = sqliteTable("notifications", {
  id: id(),
  userId: userId(),
  kind: text("kind").$type<"deal" | "morning" | "calendar" | "system">().notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  url: text("url"),
  dedupeKey: text("dedupe_key"), // e.g. deal:<itemId>:<price>
  readAt: integer("read_at"),
  createdAt: createdAt(),
});

/** Background scheduler bookkeeping (one row per job name). */
export const jobRuns = sqliteTable("job_runs", {
  name: text("name").primaryKey(),
  lastRunAt: integer("last_run_at"),
  lastStatus: text("last_status"),
  lastError: text("last_error"),
});

/** Cached FX rates (base currency → rates). */
export const fxRates = sqliteTable("fx_rates", {
  base: text("base").primaryKey(),
  rates: text("rates", { mode: "json" }).$type<Record<string, number>>().notNull(),
  fetchedAt: integer("fetched_at").notNull(),
});

export const priceChecks = sqliteTable("price_checks", {
  id: id(),
  itemId: text("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  price: real("price").notNull(),
  currency: text("currency").notNull(),
  checkedAt: integer("checked_at").notNull(),
});

export const tryOnCache = sqliteTable("try_on_cache", {
  key: text("key").primaryKey(), // hash(person photo + item ids + provider)
  userId: userId(),
  imagePath: text("image_path").notNull(),
  provider: text("provider"),
  itemIds: text("item_ids", { mode: "json" }).$type<string[]>().notNull().default([]),
  createdAt: createdAt(),
});

/**
 * Photo-real portrait avatar renders (src/lib/portrait). One row per (look, angle) render; regenerated renders are
 * kept as history under a suffixed key so they still count towards the shared daily render cap.
 */
export const portraits = sqliteTable(
  "portraits",
  {
    key: text("key").primaryKey(), // hash(identity photos + measurements hint + items + angle + prompt version + model [+ front render])
    userId: userId(),
    itemKey: text("item_key").notNull(), // "base" or sorted item ids joined with ","
    angle: text("angle").notNull(),
    imagePath: text("image_path").notNull(),
    promptVersion: integer("prompt_version").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("portraits_user_created").on(t.userId, t.createdAt)],
);

/**
 * One row per AI provider call (ok or failed), for the Me usage meter. Cost is estimated on read from the token
 * counts and the price table in src/lib/ai/pricing.ts. userId is null for calls not tied to a request.
 */
export const aiUsage = sqliteTable(
  "ai_usage",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id"),
    provider: text("provider").notNull(),
    task: text("task").notNull(),
    model: text("model").notNull(),
    kind: text("kind").$type<"text" | "image" | "search">().notNull(),
    imageSize: text("image_size"),
    ok: integer("ok", { mode: "boolean" }).notNull(),
    /** Token counts by modality (null when the provider reported none). */
    tokens: text("tokens", { mode: "json" }).$type<{
      inputText: number;
      inputImage: number;
      cacheRead: number;
      cacheWrite: number;
      outputText: number;
      outputImage: number;
      thoughts: number;
    } | null>(),
    images: integer("images"),
    searches: integer("searches"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("ai_usage_created").on(t.createdAt)],
);

/** Text/vision answers reused for identical requests (src/lib/ai/cache-policy.ts). Images are hashed into the key. */
export const aiCache = sqliteTable("ai_cache", {
  key: text("key").primaryKey(),
  task: text("task").notNull(),
  value: text("value", { mode: "json" }).notNull(),
  expiresAt: integer("expires_at").notNull(),
});

// ---------- shop: the owner's favourite stores and the picks found there ----------
export type StoreStatus = "new" | "refreshing" | "ok" | "blocked" | "no_results" | "no_key" | "capped" | "error";

/** A shopping site the owner added ("Myntra" → myntra.com). Picks are searched for on this domain only. */
export const stores = sqliteTable(
  "stores",
  {
    id: id(),
    userId: userId(),
    domain: text("domain").notNull(), // registrable host, e.g. "myntra.com"
    name: text("name").notNull(), // display name, e.g. "Myntra"
    currency: text("currency").notNull(), // the budget this store's prices count against (INR | CAD)
    paused: integer("paused", { mode: "boolean" }).notNull().default(false),
    status: text("status").$type<StoreStatus>().notNull().default("new"),
    lastError: text("last_error"),
    lastRefreshedAt: integer("last_refreshed_at"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("stores_user_domain").on(t.userId, t.domain)],
);

export type PickStatus = "active" | "dismissed" | "wishlisted";

/** A product found on one of the owner's stores. Deduplicated per user by URL. */
export const storePicks = sqliteTable(
  "store_picks",
  {
    id: id(),
    userId: userId(),
    storeId: text("store_id").notNull().references(() => stores.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    name: text("name").notNull(),
    brand: text("brand"),
    image: text("image"), // remote product image URL (or /demo/... for seeded demo picks)
    price: real("price"),
    mrp: real("mrp"), // list price before discount, when the page shows one
    currency: text("currency"),
    priceVerified: integer("price_verified", { mode: "boolean" }).notNull().default(false),
    categoryGroup: text("category_group").$type<CategoryGroup>().notNull(),
    category: text("category").notNull(),
    colors: text("colors", { mode: "json" }).$type<Color[]>().notNull().default([]),
    formality: integer("formality").notNull().default(3),
    warmth: integer("warmth").notNull().default(3),
    occasions: text("occasions", { mode: "json" }).$type<string[]>().notNull().default([]),
    score: real("score").notNull().default(0),
    reason: text("reason").notNull().default(""),
    goesWith: integer("goes_with").notNull().default(0),
    unlocks: integer("unlocks").notNull().default(0),
    status: text("status").$type<PickStatus>().notNull().default("active"),
    wishlistItemId: text("wishlist_item_id"),
    firstSeenAt: integer("first_seen_at").notNull(),
    lastSeenAt: integer("last_seen_at").notNull(),
  },
  (t) => [uniqueIndex("store_picks_user_url").on(t.userId, t.url), index("store_picks_store").on(t.storeId, t.status)],
);

/** Price history per pick (like price_checks for wishlist items). */
export const storePickPrices = sqliteTable("store_pick_prices", {
  id: id(),
  pickId: text("pick_id").notNull().references(() => storePicks.id, { onDelete: "cascade" }),
  price: real("price").notNull(),
  mrp: real("mrp"),
  currency: text("currency").notNull(),
  verified: integer("verified", { mode: "boolean" }).notNull().default(false),
  checkedAt: integer("checked_at").notNull(),
});
