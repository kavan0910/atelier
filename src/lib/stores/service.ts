import "server-only";
/**
 * Shop "stores", bound to the DB: the owner's favourite shopping sites and the picks Atelier finds there.
 *
 *   listStoresData(userId)                 // everything the Shop section shows
 *   addStore(userId, "Myntra")             // name or URL → domain, SSRF + DNS checked
 *   refreshStores(userId, { manual })      // AI search → page reads → rank → upsert picks (capped)
 *   dismissPick / wishlistPick             // "Not for me" (a negative signal) / into the wishlist + price tracking
 */
import { and, asc, desc, eq, inArray, like, ne } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { getProfile, updateProfile } from "@/lib/auth/profile";
import { aiStatus, searchWeb } from "@/lib/ai/provider";
import { aiPrefs } from "@/lib/ai/preferences";
import { listItems, createItem } from "@/lib/wardrobe/queries";
import { saveImage } from "@/lib/wardrobe/storage";
import { safeFetch } from "@/lib/wardrobe/product";
import { checkUrl } from "@/lib/wardrobe/url-safety";
import { computeBudgets, monthKey, remainingIn } from "@/lib/money/budget-core";
import { getMoneySettings, listPurchases } from "@/lib/money/budget";
import { cachedRates, getRates } from "@/lib/money/fx";
import { careKind } from "@/lib/wardrobe/care";
import { archetypeGaps, occasionWeights, topOccasions, type Frame } from "@/lib/money/gaps-core";
import { climateFor } from "@/lib/money/gaps";
import { getIndianWear } from "@/lib/wardrobe/indian-wear-server";
import type { StoreStatus } from "@/lib/db/schema";
import { capsFromEnv, dayKey, planRefresh, type StoreCaps } from "./caps";
import { discoverStore, guessGroup, readSeeds, type DiscoverDeps, type Seed, type StoreCatalog } from "./discover";
import { NOT_APPAREL, catalogCandidates, fitsDepartment, pickText, parseCatalog, productSitemaps, sitemapProducts } from "./shopify";
import { normCurrency } from "@/lib/money/currency";
import { currencyForDomain, normaliseStoreInput, storeSuggestions, StoreInputError } from "./domain";
import { intentMatch, intentSummary, parseIntent } from "./intent";
import { buildBrief, sizeHints, suitingColours, type BriefNeed, type BriefStaple } from "./query";
import { discountPct, diversify, rankPicks, type PickCandidate, type RankContext, type RankedPick } from "./rank";
import { robotsFor } from "./robots-cache";
import { browserFetchEnabled, browserJson, readPage, worthBrowserRetry } from "./browser-fetch";
import { resolveGroundingRedirect } from "@/lib/ai/gemini";
import type { PickDTO, StoreDTO, StoresData } from "./dto";
import { withAiUser } from "@/lib/ai/usage";
import { audienceFits } from "./audience-core";
import { DESIGNER_CEILING, EXTRA_FILING, EXTRA_KINDS, EXTRA_PICKS_PER_STORE, extraCeiling, extraLimit, isReferenceSite, notSoldIn, notSoldNote, referenceNote, EXTRA_LABEL, EXTRA_SITES, MAX_EXTRA_STORES, extraMatch, extraSearch, rankExtras, type ExtraKind, type StoreKind } from "./extras-core";

import { cachedAudiences, screenAudience } from "./audience";
import { listFragrances, ownedFragrances, productFamilies, userClimate } from "@/lib/fragrance/service";
import { gapReason } from "@/lib/fragrance/core";
import { fromPreferredHouse, isDesignerHouse, isDupe, isKnockoff, parsePrefs, preferredHouses } from "@/lib/fragrance/prefs";

export { StoreInputError };

export const MAX_STORES = 50;
/** Picks kept active per store (best first); the Shop rail shows the top 8. */
export const KEEP_PER_STORE = 12;
export const SHOW_PER_STORE = 8;
/** Picks scoring below this (out of 100) are left out. */
const MIN_PICK_SCORE = 30;
const STALE_MS = 7 * 24 * 60 * 60 * 1000;
const PAGE_MAX = 4 * 1024 * 1024;
const PAGE_TIMEOUT_MS = 8_000;
const CATALOG_MAX = 6 * 1024 * 1024;
const CATALOG_TIMEOUT_MS = 12_000;
/** Newest products taken from a sitemap; their pages are read up to the per-store page cap. */
const SITEMAP_PAGES = 16;
/** Pause between two catalogue reads in one refresh (Shopify throttles /products.json per client IP). */
const CATALOG_GAP_MS = 3_000;
const is429 = (e: unknown) => /\b429\b/.test(e instanceof Error ? e.message : String(e));
const USAGE_PREFIX = "store-ai:";

const newId = (p: string) => `${p}_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;

// ───────────── usage counter (job_runs rows "store-ai:<userId>:<day>", lastStatus "n:<count>") ─────────────

function usageName(userId: string, now: number) {
  return `${USAGE_PREFIX}${userId}:${dayKey(now)}`;
}
export function usedToday(userId: string, now = Date.now()): number {
  const row = db.select().from(schema.jobRuns).where(eq(schema.jobRuns.name, usageName(userId, now))).get();
  return Number(/^n:(\d+)$/.exec(row?.lastStatus ?? "")?.[1] ?? 0);
}
function bumpUsage(userId: string, now: number) {
  const name = usageName(userId, now);
  const set = { lastRunAt: now, lastStatus: `n:${usedToday(userId, now) + 1}`, lastError: null };
  db.insert(schema.jobRuns).values({ name, ...set }).onConflictDoUpdate({ target: schema.jobRuns.name, set }).run();
  // Housekeeping: drop this user's counters from previous days.
  db.delete(schema.jobRuns).where(and(like(schema.jobRuns.name, `${USAGE_PREFIX}${userId}:%`), ne(schema.jobRuns.name, name))).run();
}

// ───────────── reading ─────────────

const g = globalThis as unknown as { __atelierStoreRuns?: Set<string> };
const inFlight = () => (g.__atelierStoreRuns ??= new Set());

function toPickDTO(p: typeof schema.storePicks.$inferSelect, history: { price: number; checkedAt: number }[]): PickDTO {
  return {
    id: p.id,
    url: p.url,
    name: p.name,
    brand: p.brand,
    image: p.image,
    price: p.price,
    mrp: p.mrp,
    currency: p.currency,
    priceVerified: p.priceVerified,
    categoryGroup: p.categoryGroup,
    category: p.category,
    colors: p.colors,
    reason: p.reason,
    score: p.score,
    discountPct: discountPct(p.price, p.mrp),
    goesWith: p.goesWith ?? 0,
    history,
  };
}

export function listStoresData(userId: string, now = Date.now()): StoresData {
  ensureExtraStores(userId);
  const rows = db.select().from(schema.stores).where(eq(schema.stores.userId, userId)).orderBy(asc(schema.stores.createdAt)).all();
  const frame = listFrame(userId);
  const kinds = storeKinds(userId);
  const extraIds = new Set(rows.filter((r) => kindOf(kinds, r.domain) !== "clothing").map((r) => r.id));
  const picks = rows.length
    ? db
        .select()
        .from(schema.storePicks)
        .where(and(eq(schema.storePicks.userId, userId), eq(schema.storePicks.status, "active")))
        .orderBy(desc(schema.storePicks.score))
        .all()
        // Gift cards and other non-clothing are never shown, nor children's or other-department pieces, including
        // picks saved before those filters existed.
        .filter((p) => (extraIds.has(p.storeId) || !NOT_APPAREL.test(`${p.name} ${p.category}`)) && fitsDepartment(pickText(p), frame))
    : [];
  // Picks the AI department check found to be for someone else (women's or children's, for a men's Shop).
  if (picks.length && frame !== "neutral") {
    const verdicts = cachedAudiences(picks.map((p) => p.url), now);
    for (let i = picks.length - 1; i >= 0; i--) if (!audienceFits(verdicts.get(picks[i].url), frame)) picks.splice(i, 1);
  }
  const ids = picks.map((p) => p.id);
  const hist = new Map<string, { price: number; checkedAt: number }[]>();
  if (ids.length) {
    for (const h of db.select().from(schema.storePickPrices).where(inArray(schema.storePickPrices.pickId, ids)).orderBy(asc(schema.storePickPrices.checkedAt)).all()) {
      const arr = hist.get(h.pickId) ?? [];
      arr.push({ price: h.price, checkedAt: h.checkedAt });
      hist.set(h.pickId, arr);
    }
  }
  const running = inFlight();
  const stores: StoreDTO[] = rows.map((s) => ({
    id: s.id,
    name: s.name,
    domain: s.domain,
    currency: s.currency,
    paused: s.paused,
    ...storeState(s, running.has(`${userId}:${s.id}`), now),
    lastRefreshedAt: s.lastRefreshedAt,
    kind: kindOf(kinds, s.domain),
    picks: showable(picks.filter((p) => p.storeId === s.id)).slice(0, SHOW_PER_STORE).map((p) => toPickDTO(p, hist.get(p.id) ?? [])),
  }));
  const caps = capsFromEnv();
  return {
    now,
    aiMissing: aiStatus({ text: aiPrefs(userId).text }).text ? null : "Store picks need a Gemini or Anthropic key. Add one in Me → AI; either one works.",
    department: departmentOf(getMoneySettings(userId).shopDepartment, getProfile(userId).bodyFrame),
    intent: intentDTO(getMoneySettings(userId).shopIntent),
    stores,
    suggestions: storeSuggestions(rows.map((r) => r.domain), {
      indian: getMoneySettings(userId).budgets?.INR != null || getIndianWear(userId).on,
    }).map((k) => ({ name: k.name, domain: k.domain })),
    usage: { usedToday: usedToday(userId, now), dailyLimit: caps.daily },
    extras: extraCaps(userId, now),
    maxStores: MAX_STORES,
    fragrances: listFragrances(userId),
  };
}

function intentDTO(text: string | undefined): StoresData["intent"] {
  const it = parseIntent(text);
  return it ? { text: it.text, summary: intentSummary(it) } : null;
}

/** A store's picks to show: those without a store photo only when it has fewer than MIN_PHOTO_PICKS with one. */
const MIN_PHOTO_PICKS = 4;
function showable<T extends { image: string | null }>(rows: T[]): T[] {
  const withPhoto = rows.filter((p) => p.image);
  return withPhoto.length >= MIN_PHOTO_PICKS ? withPhoto : rows;
}

/**
 * What a store's card says. A perfume encyclopedia (Fragrantica) isn't a shop and is never searched; a "searches are
 * used up" note is about one day only, so from the next day it reads as waiting for the next check.
 */
function storeState(s: typeof schema.stores.$inferSelect, running: boolean, now: number): Pick<StoreDTO, "status" | "lastError"> {
  if (isReferenceSite(s.domain)) return { status: "no_results", lastError: referenceNote(s.name) };
  if (notSoldIn(s.domain, s.currency)) return { status: "no_results", lastError: notSoldNote(s.name) };
  if (running) return { status: "refreshing", lastError: s.lastError };
  const status = s.status === "refreshing" ? "error" : s.status;
  if (status === "capped" && s.lastRefreshedAt != null && dayKey(s.lastRefreshedAt) !== dayKey(now)) {
    return { status, lastError: `${s.name} is searched on the next check.` };
  }
  return { status, lastError: s.lastError };
}

/** The department as the UI shows it, and whether the owner has chosen it yet. */
function departmentOf(dep: "men" | "women" | "all" | undefined, bodyFrame: string | null | undefined): StoresData["department"] {
  if (dep) return { value: dep, chosen: true };
  return { value: bodyFrame === "masculine" ? "men" : bodyFrame === "feminine" ? "women" : "all", chosen: false };
}

const listFrame = (userId: string) => departmentFrame(getMoneySettings(userId).shopDepartment, getProfile(userId).bodyFrame);

/** The department store picks search: the Shop setting wins, else the body frame (neutral = both). */
export function departmentFrame(dep: "men" | "women" | "all" | undefined, bodyFrame: string | null | undefined): Frame {
  if (dep === "men") return "masculine" as Frame;
  if (dep === "women") return "feminine" as Frame;
  if (dep === "all") return "neutral" as Frame;
  return ((bodyFrame ?? "neutral") as Frame);
}

/**
 * Drop picks that are still just suggestions (not wishlisted, not dismissed), e.g. after the department changes,
 * and let every store be searched again straight away.
 */
export function clearActivePicks(userId: string): void {
  db.update(schema.stores).set({ lastRefreshedAt: null }).where(eq(schema.stores.userId, userId)).run();
  const ids = db
    .select({ id: schema.storePicks.id })
    .from(schema.storePicks)
    .where(and(eq(schema.storePicks.userId, userId), eq(schema.storePicks.status, "active")))
    .all()
    .map((r) => r.id);
  if (!ids.length) return;
  db.delete(schema.storePickPrices).where(inArray(schema.storePickPrices.pickId, ids)).run();
  db.delete(schema.storePicks).where(inArray(schema.storePicks.id, ids)).run();
}

// ───────────── Shop extras: fragrance and caps sites ─────────────

/** Which of the user's stores are fragrance or caps sites (by domain). Everything else is a clothing store. */
export function storeKinds(userId: string): Record<string, ExtraKind> {
  return getMoneySettings(userId).extraStores ?? {};
}
const kindOf = (kinds: Record<string, ExtraKind>, domain: string): StoreKind => kinds[domain] ?? "clothing";

/** The currency extras are shopped in: INR when the user budgets or shops in INR, else CAD. */
function extrasCurrency(userId: string): "INR" | "CAD" {
  const s = getMoneySettings(userId);
  if (s.budgets?.INR != null) return "INR";
  const rows = db.select({ c: schema.stores.currency }).from(schema.stores).where(eq(schema.stores.userId, userId)).all();
  const inr = rows.filter((r) => r.c === "INR").length;
  return inr > 0 && inr >= rows.length / 2 ? "INR" : s.homeCurrency === "INR" ? "INR" : "CAD";
}

function saveKinds(userId: string, kinds: Record<string, ExtraKind>, seeded?: boolean) {
  const settings = { ...(getProfile(userId).settings ?? {}) } as Record<string, unknown>;
  settings.extraStores = kinds;
  if (seeded) settings.extrasSeeded = true;
  updateProfile(userId, { settings: settings as never });
}

/** Add Atelier's starter fragrance and caps sites once (they don't count against the clothing store limit). */
export function ensureExtraStores(userId: string): void {
  const s = getMoneySettings(userId);
  if (s.extrasSeeded) return;
  const cur = extrasCurrency(userId);
  const kinds = { ...(s.extraStores ?? {}) };
  const have = new Set(db.select({ d: schema.stores.domain }).from(schema.stores).where(eq(schema.stores.userId, userId)).all().map((r) => r.d));
  for (const kind of EXTRA_KINDS) {
    for (const site of EXTRA_SITES[cur][kind]) {
      if (have.has(site.domain)) continue;
      db.insert(schema.stores).values({ id: newId("st"), userId, domain: site.domain, name: site.name, currency: site.currency, status: "new" }).run();
      have.add(site.domain);
      kinds[site.domain] = kind;
    }
  }
  saveKinds(userId, kinds, true);
}

/** The most a pick of this kind may cost now: the kind's usual ceiling or what's left of the month's budget. */
export function extraCaps(userId: string, now = Date.now(), rates = cachedRates()): StoresData["extras"] {
  const cur = extrasCurrency(userId);
  let rem: number | null = null;
  if (rates) {
    const budget = computeBudgets({ settings: getMoneySettings(userId), items: listPurchases(userId), month: monthKey(now), rates });
    rem = remainingIn(budget, cur, rates);
  }
  return { currency: cur, caps: { fragrance: extraLimitFor(userId, "fragrance", cur, rem, now), caps: extraLimitFor(userId, "caps", cur, rem, now), designer: designerLimitFor(userId, cur, now) }, maxStores: MAX_EXTRA_STORES };
}

/** Spent on perfume this month (owned perfumes with a purchase date this month, in `currency`). */
export function fragranceSpent(userId: string, currency: string, now = Date.now()): number {
  const month = monthKey(now);
  return db
    .select({ name: schema.items.name, category: schema.items.category, categoryGroup: schema.items.categoryGroup, price: schema.items.price, currency: schema.items.currency, purchasedAt: schema.items.purchasedAt })
    .from(schema.items)
    .where(and(eq(schema.items.userId, userId), eq(schema.items.status, "owned")))
    .all()
    .filter((i) => i.price != null && i.purchasedAt != null && i.currency === currency && monthKey(i.purchasedAt) === month && careKind({ categoryGroup: i.categoryGroup, category: i.category, name: i.name }) === "fragrance")
    .reduce((s, i) => s + (i.price ?? 0), 0);
}

/** The Fragrance & caps settings as the limits use them. */
export function fragranceBudget(userId: string, now = Date.now()) {
  const s = getMoneySettings(userId);
  const currency = extrasCurrency(userId);
  const perBottle = parsePrefs(s.fragrancePrefs, currency).maxPrice;
  const monthly = typeof s.fragranceMonthly === "number" && s.fragranceMonthly > 0 ? s.fragranceMonthly : null;
  const caps = typeof s.capsMaxPrice === "number" && s.capsMaxPrice > 0 ? s.capsMaxPrice : null;
  const designer = typeof s.designerMaxPrice === "number" && s.designerMaxPrice > 0 ? s.designerMaxPrice : null;
  const spent = fragranceSpent(userId, currency, now);
  return {
    currency,
    monthly,
    perBottle,
    caps,
    designer,
    spent,
    left: monthly != null ? monthly - spent : null,
    defaults: { perBottle: extraCeiling("fragrance", currency), caps: extraCeiling("caps", currency), designer: DESIGNER_CEILING[currency] },
  };
}

/** The most a designer bottle may cost now: the designer limit, never more than what's left of the monthly perfume budget. */
export function designerLimitFor(userId: string, currency: "INR" | "CAD", now = Date.now()): number {
  const b = fragranceBudget(userId, now);
  return extraLimit("fragrance", currency, { perItem: b.designer ?? DESIGNER_CEILING[currency], remainingOverall: null, fragranceLeft: b.currency === currency ? b.left : null });
}

/** The most a fragrance or cap pick may cost now (see extraLimit). */
function extraLimitFor(userId: string, kind: ExtraKind, currency: "INR" | "CAD", remainingOverall: number | null, now = Date.now()): number {
  const b = fragranceBudget(userId, now);
  return extraLimit(kind, currency, { perItem: kind === "fragrance" ? b.perBottle : b.caps, remainingOverall, fragranceLeft: kind === "fragrance" && b.currency === currency ? b.left : null });
}

// ───────────── store CRUD ─────────────

export async function addStore(userId: string, input: string, kind: StoreKind = "clothing") {
  // New stores count against CAD unless the domain is Indian (.in or a known Indian store). Extras follow the
  // currency the extras are shopped in.
  // New stores count against the currency you mostly shop in, unless the domain says otherwise (.in, .ca, a known
  // store); a Shopify store's own checkout currency corrects it on the first search.
  const n = normaliseStoreInput(input, extrasCurrency(userId));
  if (isReferenceSite(n.domain)) throw new StoreInputError(referenceNote(n.name));
  if (notSoldIn(n.domain, n.currency)) throw new StoreInputError(notSoldNote(n.name));
  const existing = db.select().from(schema.stores).where(eq(schema.stores.userId, userId)).all();
  if (existing.some((s) => s.domain === n.domain)) throw new StoreInputError(`${n.name} is already in your stores.`);
  const kinds = storeKinds(userId);
  const sameKind = existing.filter((s) => kindOf(kinds, s.domain) === kind).length;
  if (kind === "clothing" && sameKind >= MAX_STORES) throw new StoreInputError(`You can keep up to ${MAX_STORES} stores. Remove one first.`);
  if (kind !== "clothing" && sameKind >= MAX_EXTRA_STORES) throw new StoreInputError(`You can keep up to ${MAX_EXTRA_STORES} ${EXTRA_LABEL[kind].toLowerCase()} sites. Remove one first.`);
  // DNS check for typed-in domains: rejects ones that don't exist or resolve to private addresses. The built-in list
  // is trusted (and every page fetch is checked again by safeFetch anyway).
  if (!n.known) await checkUrl(`https://${n.domain}/`);
  const row = { id: newId("st"), userId, domain: n.domain, name: n.name, currency: n.currency, status: "new" as const };
  db.insert(schema.stores).values(row).run();
  if (kind !== "clothing") saveKinds(userId, { ...kinds, [n.domain]: kind });
  return db.select().from(schema.stores).where(eq(schema.stores.id, row.id)).get()!;
}

export function removeStore(userId: string, storeId: string): boolean {
  return db.delete(schema.stores).where(and(eq(schema.stores.userId, userId), eq(schema.stores.id, storeId))).run().changes > 0;
}

export function setStorePaused(userId: string, storeId: string, paused: boolean): boolean {
  return db.update(schema.stores).set({ paused }).where(and(eq(schema.stores.userId, userId), eq(schema.stores.id, storeId))).run().changes > 0;
}

// ───────────── refresh ─────────────

async function liveDeps(): Promise<DiscoverDeps> {
  return {
    search: (o) => searchWeb(o),
    // Plain guarded fetch, then headless Chrome for stores that time out or render prices with JavaScript.
    fetchPage: async (url) => {
      const r = await readPage(url, { maxBytes: PAGE_MAX, timeoutMs: PAGE_TIMEOUT_MS });
      return { html: r.html, finalUrl: r.finalUrl };
    },
    robots: robotsFor,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    resolveUrl: (url) => resolveGroundingRedirect(url),
    catalog: fetchShopifyCatalog,
  };
}

/**
 * A store's public Shopify catalogue (/products.json, newest 60) and its currency (/cart.js), or null when the
 * store isn't on Shopify, robots.txt disallows it, or it sells in a currency Atelier doesn't budget in. Same SSRF
 * guard as product pages.
 */
async function fetchShopifyCatalog(domain: string, opts: { wide?: boolean; prefer?: (title: string) => boolean; currency?: "INR" | "CAD"; collection?: string } = {}): Promise<StoreCatalog | "throttled" | null> {
  // One department's collection (/collections/men), when asked: for stores that sell much more than clothes.
  if (opts.collection) return collectionCatalog(domain, opts.collection);
  // 60 is plenty for 12 picks and light on the store; a specific request reads 250 (still one request) to find enough of it.
  const limit = opts.wide ? 250 : 60;
  const url = `https://${domain}/products.json?limit=${limit}`;
  try {
    if (!(await robotsFor(url)).allowed) return null;
    const get = (u: string) => safeFetch(u, { maxBytes: CATALOG_MAX, timeoutMs: CATALOG_TIMEOUT_MS, accept: "application/json" });
    let r: Awaited<ReturnType<typeof get>>;
    let bestSelling = true;
    try {
      // Best sellers first (the store's own popularity order); stores without an "all" collection answer 404.
      try {
        r = await get(`https://${domain}/collections/all/products.json?sort_by=best-selling&limit=${limit}`);
      } catch (e) {
        if (is429(e)) throw e;
        bestSelling = false;
        r = await get(url);
      }
    } catch (e) {
      // Some stores refuse plain server requests (403) or time out: read the same public catalogue in an ordinary
      // headless Chrome visit, as product pages already are (browser-fetch.ts).
      if (!is429(e) && browserFetchEnabled() && worthBrowserRetry(e)) {
        const viaBrowser = await catalogViaBrowser(domain, limit).catch(() => null);
        if (viaBrowser) return viaBrowser;
      }
      // Shopify throttles /products.json per client IP (429), sometimes for a long while. The store's own sitemap
      // lists its products too, and its product pages are ordinary storefront pages.
      return await fromSitemap(`https://${domain}`, opts.prefer, opts.currency);
    }
    // Not a Shopify catalogue (a WooCommerce or other shop): its sitemap still lists its product pages.
    if (!/json/i.test(r.contentType)) return await fromSitemap(`https://${domain}`, opts.prefer, opts.currency);
    const products = parseCatalog(JSON.parse(r.body.toString("utf8")));
    if (!products?.length) return await fromSitemap(`https://${domain}`, opts.prefer, opts.currency);
    const origin = new URL(r.finalUrl).origin;
    const currency = await shopCurrency(origin);
    if (!currency) return null;
    return { products, currency, origin, bestSelling };
  } catch {
    return null;
  }
}

/** The shop's own currency from Shopify's /cart.js; null when missing or not one Atelier budgets in. */
async function shopCurrency(origin: string): Promise<"INR" | "CAD" | null> {
  try {
    const c = await safeFetch(`${origin}/cart.js`, { maxBytes: 256 * 1024, timeoutMs: 8_000, accept: "application/json" });
    const cur = normCurrency((JSON.parse(c.body.toString("utf8")) as { currency?: string }).currency);
    return cur === "INR" || cur === "CAD" ? cur : null;
  } catch {
    return null;
  }
}

/**
 * Throttled catalogue feed: the newest product URLs from the store's own sitemap (pages are read afterwards).
 * "throttled" when the sitemap is throttled too: it's a Shopify store, so no paid AI search; read it next time.
 */
/** A public Shopify JSON endpoint: plain fetch, then the ordinary browser visit for stores that refuse plain requests. */
async function shopJson(url: string): Promise<{ body: unknown; finalUrl: string } | null> {
  if (!(await robotsFor(url)).allowed) return null;
  try {
    const r = await safeFetch(url, { maxBytes: CATALOG_MAX, timeoutMs: CATALOG_TIMEOUT_MS, accept: "application/json" });
    if (!/json/i.test(r.contentType)) return null;
    return { body: JSON.parse(r.body.toString("utf8")), finalUrl: r.finalUrl };
  } catch (e) {
    if (!browserFetchEnabled() || !worthBrowserRetry(e)) return null;
    return await browserJson(url).catch(() => null);
  }
}

const DEPT_WORDS = { masculine: /\b(men|mens|man|male|him|gents|menswear)\b/i, feminine: /\b(women|womens|woman|female|her|ladies|womenswear)\b/i };
const GARMENT_WORDS = /\b(clothing|apparel|shirts?|tees?|t-shirts?|polos?|kurtas?|jackets?|coats?|outerwear|knit(wear)?|sweaters?|trousers?|pants|jeans|denim|shorts|bottoms|tops|co-?ords?|sets?|bandhgala|nehru)\b/i;

/**
 * The store's clothing for a department, from its own collection list: collections whose name says the department
 * and a kind of clothing ("Men's Shirts", "mens-kurtas"), else clothing collections of any name, up to 5, merged.
 */
async function departmentCatalog(domain: string, frame: "masculine" | "feminine" | "neutral", fallbackCurrency: "INR" | "CAD"): Promise<StoreCatalog | null> {
  const list = await shopJson(`https://${domain}/collections.json?limit=250`);
  const cols = ((list?.body as { collections?: { handle: string; title: string; products_count?: number }[] } | null)?.collections ?? []).filter((c) => c.handle && (c.products_count ?? 1) > 0);
  if (!cols.length) return null;
  const text = (c: { handle: string; title: string }) => `${c.title} ${c.handle.replace(/-/g, " ")}`;
  const dept = frame === "neutral" ? null : DEPT_WORDS[frame];
  const other = frame === "masculine" ? DEPT_WORDS.feminine : frame === "feminine" ? DEPT_WORDS.masculine : null;
  // A collection that is the whole department ("Menswear", "All Men") first, then department + kind of clothing.
  const whole = frame === "masculine" ? /^(all[- ]?)?(men|mens|menswear|man)$/i : frame === "feminine" ? /^(all[- ]?)?(women|womens|womenswear|woman)$/i : /^(all|clothing|apparel)$/i;
  const wholeDept = cols.filter((c) => whole.test(c.handle) || whole.test(c.title.trim()));
  const ofDept = cols.filter((c) => !wholeDept.includes(c) && (!dept || dept.test(text(c))) && GARMENT_WORDS.test(text(c)) && !(other && other.test(text(c)) && !(dept && dept.test(text(c)))));
  const anyClothing = cols.filter((c) => GARMENT_WORDS.test(text(c)) && !(other && other.test(text(c))));
  const pick = [...wholeDept, ...(ofDept.length || wholeDept.length ? ofDept : anyClothing)].slice(0, 5);
  const seen = new Set<number | string>();
  let products: import("./shopify").ShopifyProduct[] = [];
  let origin = `https://${domain}`;
  for (const c of pick) {
    const r = await shopJson(`https://${domain}/collections/${encodeURIComponent(c.handle)}/products.json?limit=250`);
    const ps = parseCatalog(r?.body) ?? [];
    if (r) origin = new URL(r.finalUrl).origin;
    for (const p of ps) {
      const id = (p as { id?: number }).id ?? p.handle;
      if (id == null || seen.has(id)) continue;
      seen.add(id);
      products = [...products, p];
    }
  }
  if (!products.length) return null;
  // The checkout's currency (some stores' robots.txt keeps /cart.js from crawlers; the store's own currency then).
  const currency = (await shopCurrency(origin)) ?? fallbackCurrency;
  return { products, currency, origin, bestSelling: false };
}

/** One collection of a Shopify store (e.g. "men"), up to 250 products, plain fetch then the browser. Null if missing. */
async function collectionCatalog(domain: string, handle: string): Promise<StoreCatalog | null> {
  if (handle.startsWith("dept:")) {
    const [, frame, cur] = handle.split(":");
    return departmentCatalog(domain, frame as "masculine" | "feminine" | "neutral", cur === "CAD" ? "CAD" : "INR");
  }
  const url = `https://${domain}/collections/${encodeURIComponent(handle)}/products.json?limit=250`;
  if (!(await robotsFor(url)).allowed) return null;
  let body: unknown;
  let finalUrl = url;
  try {
    const r = await safeFetch(url, { maxBytes: CATALOG_MAX, timeoutMs: CATALOG_TIMEOUT_MS, accept: "application/json" });
    if (!/json/i.test(r.contentType)) return null;
    body = JSON.parse(r.body.toString("utf8"));
    finalUrl = r.finalUrl;
  } catch (e) {
    if (!browserFetchEnabled() || !worthBrowserRetry(e)) return null;
    const b = await browserJson(url).catch(() => null);
    if (!b) return null;
    body = b.body;
    finalUrl = b.finalUrl;
  }
  const products = parseCatalog(body);
  if (!products?.length) return null;
  const origin = new URL(finalUrl).origin;
  const currency = (await shopCurrency(origin)) ?? (await browserJson(`${origin}/cart.js`).then((c) => normCurrency((c.body as { currency?: string }).currency ?? null)).catch(() => null));
  if (currency !== "INR" && currency !== "CAD") return null;
  return { products, currency, origin, bestSelling: false };
}

/** A Shopify catalogue (best sellers first) and its currency, read through the browser. Null when it isn't one. */
async function catalogViaBrowser(domain: string, limit: number): Promise<StoreCatalog | null> {
  let bestSelling = true;
  let r: { body: unknown; finalUrl: string };
  try {
    r = await browserJson(`https://${domain}/collections/all/products.json?sort_by=best-selling&limit=${limit}`);
  } catch {
    bestSelling = false;
    r = await browserJson(`https://${domain}/products.json?limit=${limit}`);
  }
  const products = parseCatalog(r.body);
  if (!products?.length) return null;
  const origin = new URL(r.finalUrl).origin;
  const cart = await browserJson(`${origin}/cart.js`).catch(() => null);
  const currency = normCurrency((cart?.body as { currency?: string } | null)?.currency ?? null);
  if (currency !== "INR" && currency !== "CAD") return null;
  return { products, currency, origin, bestSelling };
}

async function fromSitemap(start: string, prefer?: (title: string) => boolean, fallbackCurrency: "INR" | "CAD" = "CAD"): Promise<StoreCatalog | "throttled" | null> {
  const getXml = (u: string) => safeFetch(u, { maxBytes: CATALOG_MAX, timeoutMs: CATALOG_TIMEOUT_MS, accept: "application/xml,text/xml;q=0.9,*/*;q=0.5" });
  try {
    if (!(await robotsFor(`${start}/sitemap.xml`)).allowed) return "throttled";
    // The sitemap index: robots.txt's Sitemap line (WordPress: wp-sitemap.xml), else /sitemap.xml.
    let indexUrl = `${start}/sitemap.xml`;
    try {
      const robots = (await safeFetch(`${start}/robots.txt`, { maxBytes: 256 * 1024, timeoutMs: 8_000, accept: "text/plain" })).body.toString("utf8");
      const listed = /^\s*sitemap:\s*(\S+)/im.exec(robots)?.[1];
      if (listed) indexUrl = new URL(listed, start).href;
    } catch {
      /* no robots.txt: try /sitemap.xml */
    }
    const index = await getXml(indexUrl);
    const origin = new URL(index.finalUrl).origin;
    const maps = productSitemaps(index.body.toString("utf8"), origin);
    if (!maps.length) return null;
    const map = await getXml(maps[0]);
    // With a request, pages whose title matches it are read first (newest first within each half).
    const all = sitemapProducts(map.body.toString("utf8"), origin, prefer ? 2000 : SITEMAP_PAGES);
    const pages = prefer ? [...all.filter((p) => prefer(p.title)), ...all.filter((p) => !prefer(p.title))].slice(0, SITEMAP_PAGES) : all;
    if (!pages.length) return null;
    // Shopify answers /cart.js; other shops price in their country's currency (.in → INR).
    const currency = (await shopCurrency(origin)) ?? currencyForDomain(new URL(origin).hostname.replace(/^www\./, ""), fallbackCurrency);
    return { pages, currency, origin };
  } catch (e) {
    return is429(e) ? "throttled" : null;
  }
}

type UserCtx = Awaited<ReturnType<typeof userContext>>;

async function userContext(userId: string, now: number) {
  const profile = getProfile(userId);
  const settings = getMoneySettings(userId);
  const rates = await getRates();
  const budget = computeBudgets({ settings, items: listPurchases(userId), month: monthKey(now), rates });
  const rows = listItems(userId, { status: ["owned", "wishlist"] });
  const owned = rows.filter((r) => r.status === "owned");
  const wishlist = rows.filter((r) => r.status === "wishlist");
  const frame = departmentFrame(settings.shopDepartment, profile.bodyFrame);
  const indianWear = getIndianWear(userId).on;
  const gaps = archetypeGaps(owned, { climate: climateFor(settings), frame, limit: 5, indianWear });
  const occasions = topOccasions(occasionWeights(owned), [], 4);
  const fitCount = new Map<string, number>();
  for (const o of owned) if (o.fit) fitCount.set(o.fit.toLowerCase(), (fitCount.get(o.fit.toLowerCase()) ?? 0) + 1 + o.wearCount);
  const fits = [...fitCount.entries()].sort((a, b) => b[1] - a[1]).map(([f]) => f);
  const suit = suitingColours(profile.skinTone, profile.hairColor);
  const staples = staplesOf(owned, suit.names);
  const intent = parseIntent(settings.shopIntent);
  const dismissed = db
    .select({ categoryGroup: schema.storePicks.categoryGroup, category: schema.storePicks.category, colors: schema.storePicks.colors })
    .from(schema.storePicks)
    .where(and(eq(schema.storePicks.userId, userId), eq(schema.storePicks.status, "dismissed")))
    .orderBy(desc(schema.storePicks.lastSeenAt))
    .limit(40)
    .all();
  // Brands they own (most worn first) and wishlist: what a marketplace search should aim for.
  const brandWear = new Map<string, number>();
  for (const o of owned) if (o.brand?.trim()) brandWear.set(o.brand.trim(), (brandWear.get(o.brand.trim()) ?? 0) + 1 + o.wearCount);
  for (const w of wishlist) if (w.brand?.trim()) brandWear.set(w.brand.trim(), (brandWear.get(w.brand.trim()) ?? 0) + 1);
  const brands = [...brandWear.entries()].sort((a, b) => b[1] - a[1]).map(([b]) => b).filter((b) => !/^(the sole supplier|unknown|na|n\/a)$/i.test(b));
  return {
    profile,
    frame,
    brands,
    kinds: storeKinds(userId),
    indianWear,
    suit,
    staples,
    intent,
    sizes: sizeHints(profile.measurements ?? {}, frame),
    needs: gaps.map((gp): BriefNeed => ({ label: gp.label, categoryGroup: gp.categoryGroup, color: gp.color.name, looks: gp.looks })),
    occasions,
    fits,
    owned,
    wishlist,
    dismissed,
    remaining: (cur: string | null) => (cur ? remainingIn(budget, cur, rates) : null),
  };
}

/** Upsert ranked picks for a store; keep price history; expire picks not seen for a week; keep the best 12. */
export function savePicks(userId: string, storeId: string, ranked: RankedPick[], now: number, opts: { exclusive?: boolean } = {}) {
  const existing = new Map(db.select().from(schema.storePicks).where(eq(schema.storePicks.userId, userId)).all().map((p) => [p.url, p]));
  db.transaction((tx) => {
    for (const r of ranked) {
      const prev = existing.get(r.url);
      const fields = {
        name: r.name,
        brand: r.brand,
        image: r.image,
        price: r.price,
        mrp: r.mrp,
        currency: r.currency,
        priceVerified: r.priceVerified,
        categoryGroup: r.categoryGroup,
        category: r.category,
        colors: r.colors,
        formality: r.formality,
        warmth: r.warmth,
        occasions: r.occasions,
        score: r.score,
        reason: r.reason,
        goesWith: r.goesWith,
        unlocks: r.unlocks,
        lastSeenAt: now,
      };
      let pickId: string;
      if (prev) {
        pickId = prev.id;
        // Dismissed and wishlisted picks keep their status; only the sighting is recorded.
        if (prev.status === "active") tx.update(schema.storePicks).set({ ...fields, storeId }).where(eq(schema.storePicks.id, prev.id)).run();
        else tx.update(schema.storePicks).set({ lastSeenAt: now }).where(eq(schema.storePicks.id, prev.id)).run();
      } else {
        pickId = newId("pk");
        tx.insert(schema.storePicks).values({ id: pickId, userId, storeId, url: r.url, ...fields, status: "active", firstSeenAt: now }).run();
      }
      if (r.price != null && r.currency) {
        tx.insert(schema.storePickPrices).values({ id: newId("pp"), pickId, price: r.price, mrp: r.mrp, currency: r.currency, verified: r.priceVerified, checkedAt: now }).run();
      }
    }
    // Expire stale active picks, then trim to the best KEEP_PER_STORE.
    const active = tx
      .select()
      .from(schema.storePicks)
      .where(and(eq(schema.storePicks.storeId, storeId), eq(schema.storePicks.status, "active")))
      .orderBy(desc(schema.storePicks.score))
      .all();
    // exclusive: `ranked` is the store's whole selection, so active picks not in it go now (not after a week).
    const chosen = new Set(ranked.map((r) => r.url));
    const drop = active.filter((p, i) => now - p.lastSeenAt > STALE_MS || i >= KEEP_PER_STORE || (opts.exclusive && !chosen.has(p.url))).map((p) => p.id);
    if (drop.length) tx.delete(schema.storePicks).where(inArray(schema.storePicks.id, drop)).run();
  });
}

/** The 3 kinds of piece they own and wear most, their colours, and a flattering colour they don't have it in yet. */
function staplesOf(owned: ReturnType<typeof listItems>, suitNames: readonly string[]): BriefStaple[] {
  const by = new Map<string, { category: string; categoryGroup: BriefStaple["categoryGroup"]; owned: number; weight: number; colors: string[] }>();
  for (const o of owned) {
    const key = o.category.toLowerCase().trim();
    const row = by.get(key) ?? { category: o.category, categoryGroup: o.categoryGroup, owned: 0, weight: 0, colors: [] };
    row.owned++;
    row.weight += 1 + Math.min(o.wearCount ?? 0, 20) * 0.25;
    const c = o.colors[0]?.name?.toLowerCase();
    if (c && !row.colors.includes(c)) row.colors.push(c);
    by.set(key, row);
  }
  return [...by.values()]
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 3)
    .map((s) => ({
      category: s.category,
      categoryGroup: s.categoryGroup,
      owned: s.owned,
      colors: s.colors,
      tryColor: suitNames.find((n) => !s.colors.some((c) => c.includes(n.toLowerCase()) || n.toLowerCase().includes(c))),
    }));
}

const rankContext = (ctx: UserCtx): RankContext => ({
  owned: ctx.owned,
  wishlist: ctx.wishlist,
  suit: ctx.suit,
  tasteProfile: ctx.profile.tasteProfile ?? "",
  dismissed: ctx.dismissed,
  remaining: ctx.remaining,
  indianWear: ctx.indianWear,
  intent: ctx.intent,
  brands: new Set(ctx.brands.map((b) => b.toLowerCase())),
  plusSize: ctx.sizes.some((s) => /XXL|3XL|plus/i.test(s)),
});

/** Rank against the wardrobe, then keep a varied best KEEP_PER_STORE (see rank.diversify). */
function selectPicks(cands: readonly PickCandidate[], ctx: UserCtx): RankedPick[] {
  // Every path (catalogue, sitemap, AI search) passes this gate: no children's or other-department pieces.
  const ranked = rankPicks(cands.filter((c) => fitsDepartment(pickText(c), ctx.frame)), rankContext(ctx));
  // Clear misfits (way over budget, far above a normal price, disliked) aren't worth a slot even in a thin store.
  return diversify(ranked.filter((r) => r.score >= MIN_PICK_SCORE), KEEP_PER_STORE);
}

/**
 * selectPicks, then the AI department check on just the chosen picks (not the whole catalogue); any dropped are
 * replaced by the next best, a few rounds at most.
 */
async function selectScreened(cands: readonly PickCandidate[], ctx: UserCtx, now: number): Promise<RankedPick[]> {
  const out = new Set<string>();
  let ranked = selectPicks(cands, ctx);
  for (let round = 0; round < 4; round++) {
    const kept = await screenAudience(ranked, ctx.frame, now);
    if (kept.length === ranked.length) return ranked;
    for (const r of ranked) if (!kept.includes(r)) out.add(r.url);
    ranked = selectPicks(cands.filter((c) => !out.has(c.url)), ctx);
  }
  return screenAudience(ranked, ctx.frame, now);
}

/**
 * A fragrance or caps site's picks: products of that kind (filed as accessories), for this department, under the
 * price cap, ranked by best-seller order, discount and value, then the AI department check (refilling any dropped).
 */
async function selectExtras(cands: readonly PickCandidate[], ctx: UserCtx, kind: ExtraKind, currency: "INR" | "CAD", userId: string, now: number): Promise<RankedPick[]> {
  const filed = cands
    .filter((c) => extraMatch(kind, `${c.name} ${c.category}`) && fitsDepartment(pickText(c), ctx.frame))
    .map((c) => ({ ...c, ...EXTRA_FILING[kind] }));
  const dismissed = new Set(
    db
      .select({ url: schema.storePicks.url })
      .from(schema.storePicks)
      .where(and(eq(schema.storePicks.userId, userId), eq(schema.storePicks.status, "dismissed")))
      .all()
      .map((r) => r.url),
  );
  // Your Fragrance & caps settings: per bottle / per cap, and what's left of the monthly fragrance budget. Designer
  // bottles (when you like designer) may go up to the designer limit; everything else stays under the per-bottle one.
  const base = extraLimitFor(userId, kind, currency, ctx.remaining(currency), now);
  const likesDesigner = kind === "fragrance" && parsePrefs(getProfile(userId).settings?.fragrancePrefs, currency).styles.includes("designer");
  const designerCap = likesDesigner ? designerLimitFor(userId, currency, now) : 0;
  const cap = Math.max(base, designerCap);
  if (likesDesigner && designerCap > base) filed.splice(0, filed.length, ...filed.filter((c) => c.price == null || c.price <= base || isDesignerHouse(`${c.name} ${c.brand ?? ""}`)));
  const opts = { kind, cap, currency, frame: ctx.frame, suit: ctx.suit.names, dismissed };
  const pick = async (pool: readonly PickCandidate[]) => (kind === "fragrance" ? collectionFit(rankExtras(pool, { ...opts, keep: 80 }), userId, now) : rankExtras(pool, opts));
  const out = new Set<string>();
  let ranked = await pick(filed);
  for (let round = 0; round < 4; round++) {
    const kept = await screenAudience(ranked, ctx.frame, now);
    if (kept.length === ranked.length) return ranked;
    for (const r of ranked) if (!kept.includes(r)) out.add(r.url);
    ranked = await pick(filed.filter((c) => !out.has(c.url)));
  }
  return screenAudience(ranked, ctx.frame, now);
}

/**
 * Perfume picks as additions to your collection: perfumes you already own are left out, and a scent family your
 * collection lacks that suits the coming week's weather and season ranks higher, with the reason on the pick.
 */
async function collectionFit(ranked: RankedPick[], userId: string, now: number): Promise<RankedPick[]> {
  const prefs = parsePrefs(getProfile(userId).settings?.fragrancePrefs, "INR");
  const likesDupes = prefs.styles.includes("dupes");
  const collection = await ownedFragrances(userId, now);
  const climate = await userClimate(userId, now);
  const owned = collection.map((e) => e.name.toLowerCase()).filter((n) => n.length >= 4);
  // Real bottles only, and only the houses your taste asks for (Middle Eastern, designer) when you chose any.
  const wantHouses = preferredHouses(prefs.styles) !== "";
  // A "bottle" under ₹500 (C$10) is a sample or decant, not a full bottle.
  const floor = (r: RankedPick) => (r.currency === "CAD" ? 10 : 500);
  const fresh = ranked.filter((r) => !owned.some((o) => r.name.toLowerCase().includes(o)) && !isKnockoff(r.name) && (r.price == null || r.price >= floor(r)) && (!wantHouses || fromPreferredHouse(`${r.name} ${r.brand ?? ""}`, prefs.styles)));
  // Scent families for the likely picks only (the top of the list plus a few designer bottles), not every candidate.
  const likely = [...new Set([...fresh.slice(0, 24), ...fresh.filter((r) => isDesignerHouse(`${r.name} ${r.brand ?? ""}`)).slice(0, 6)])];
  const families = await productFamilies(likely, now);
  const scored = fresh
    .map((r) => {
      const g = gapReason(families.get(r.url) ?? null, collection, climate);
      const text = `${r.name} ${r.brand ?? ""}`;
      const dupe = likesDupes && isDupe(text);
      const house = fromPreferredHouse(text, prefs.styles);
      const lead = [g.reason, dupe ? "An inspired-by take on a famous scent, the way you like." : null].filter(Boolean).join(" ");
      return { ...r, score: r.score + 0.35 * g.bonus + (dupe ? 0.25 : 0) + (house ? 0.3 : 0), reason: lead ? `${lead} ${r.reason}` : r.reason };
    })
    .sort((a, b) => b.score - a.score);
  if (!prefs.styles.includes("designer")) return scored.slice(0, EXTRA_PICKS_PER_STORE);
  // With designer in your taste, keep up to 3 designer bottles among the picks when the shop has them: they cost more,
  // so value for money would otherwise push them all out.
  const designer = scored.filter((r) => isDesignerHouse(`${r.name} ${r.brand ?? ""}`)).slice(0, 3);
  const rest = scored.filter((r) => !designer.includes(r)).slice(0, EXTRA_PICKS_PER_STORE - designer.length);
  return [...rest, ...designer].sort((a, b) => b.score - a.score);
}

/** The store's active picks (not among `fresh`) as candidates, so a refresh re-scores them with the current ranking. */
function activeAsCandidates(storeId: string, fresh: readonly PickCandidate[]): PickCandidate[] {
  const seen = new Set(fresh.map((c) => c.url));
  return db
    .select()
    .from(schema.storePicks)
    .where(and(eq(schema.storePicks.storeId, storeId), eq(schema.storePicks.status, "active")))
    .all()
    .filter((p) => !seen.has(p.url) && p.price != null)
    .map((p) => ({
      url: p.url, name: p.name, brand: p.brand, image: p.image, price: p.price, mrp: p.mrp, currency: p.currency,
      priceVerified: p.priceVerified, categoryGroup: p.categoryGroup, category: p.category, colors: p.colors ?? [],
      formality: p.formality ?? 3, warmth: p.warmth ?? 3, occasions: p.occasions ?? [], popularity: null,
    }));
}

/**
 * Re-score every store's active picks with the current settings (e.g. a new "What are you looking for?"), with no
 * network calls: what's already been found is re-ordered at once (picks show best score first), before the next
 * search brings in more. Nothing is dropped here; a real search replaces the selection.
 */
export async function rerankActivePicks(userId: string, now = Date.now()): Promise<void> {
  const ctx = await userContext(userId, now);
  const stores = db.select({ id: schema.stores.id }).from(schema.stores).where(eq(schema.stores.userId, userId)).all();
  for (const s of stores) {
    const cands = activeAsCandidates(s.id, []);
    if (!cands.length) continue;
    const ranked = rankPicks(cands, rankContext(ctx));
    db.transaction((tx) => {
      for (const r of ranked) {
        tx.update(schema.storePicks)
          .set({ score: r.score, reason: r.reason, goesWith: r.goesWith, unlocks: r.unlocks })
          .where(and(eq(schema.storePicks.storeId, s.id), eq(schema.storePicks.url, r.url), eq(schema.storePicks.status, "active")))
          .run();
      }
    });
  }
}

function setStatus(storeId: string, status: StoreStatus, patch: { lastError?: string | null; lastRefreshedAt?: number } = {}) {
  db.update(schema.stores).set({ status, ...patch }).where(eq(schema.stores.id, storeId)).run();
}

export type RefreshOutcome = { storeId: string; status: StoreStatus; picks: number; error?: string };

async function refreshOne(userId: string, store: typeof schema.stores.$inferSelect, ctx: UserCtx, caps: StoreCaps, deps: DiscoverDeps, now: number): Promise<RefreshOutcome> {
  const key = `${userId}:${store.id}`;
  const running = inFlight();
  if (running.has(key)) return { storeId: store.id, status: "refreshing", picks: 0 };
  running.add(key);
  setStatus(store.id, "refreshing");
  try {
    const currency = store.currency === "CAD" ? "CAD" : "INR";
    const kind = kindOf(ctx.kinds, store.domain);
    const brief = buildBrief({
      store: { name: store.name, domain: store.domain, currency },
      frame: ctx.frame,
      tasteProfile: ctx.profile.tasteProfile ?? "",
      suit: ctx.suit,
      sizes: ctx.sizes,
      needs: ctx.needs,
      staples: ctx.staples,
      intent: ctx.intent,
      occasions: ctx.occasions,
      fits: ctx.fits,
      brands: ctx.brands,
      remaining: ctx.remaining(currency),
      avoid: ctx.dismissed.slice(0, 8).map((d) => `${d.colors[0]?.name ?? ""} ${d.category}`.trim()),
      maxProducts: 10,
      indianWear: ctx.indianWear,
    });
    if (kind !== "clothing") {
      // A fragrance or caps site: its own short search (who it's for and the price cap), not the wardrobe brief.
      const fp = parsePrefs(getProfile(userId).settings?.fragrancePrefs, currency);
      const houses = kind === "fragrance" ? preferredHouses(fp.styles) : "";
      const baseCap = extraLimitFor(userId, kind, currency, ctx.remaining(currency), now);
      const searchCap = kind === "fragrance" && fp.styles.includes("designer") ? Math.max(baseCap, designerLimitFor(userId, currency, now)) : baseCap;
      const x = extraSearch(kind, { domain: store.domain, storeName: store.name, currency, cap: searchCap, frame: ctx.frame, houses });
      brief.prompt = x.prompt;
      brief.queries = x.queries;
    }
    bumpUsage(userId, now); // counted before the call so failures still count against the cap
    const found = await discoverStore(
      { store: { domain: store.domain, currency }, brief, maxSearches: caps.searchesPerCall, maxPages: caps.pagesPerStore },
      { ...deps, search: (o) => deps.search({ ...o, prefer: aiPrefs(userId).text }) },
    );
    const pool = [...found.candidates, ...activeAsCandidates(store.id, found.candidates)];
    // Prices in a currency the budget can't use (Sephora.com answers in US dollars): say so instead of "no results".
    const foreign = [...new Set(found.candidates.map((c) => c.currency).filter((c): c is string => !!c && c !== "INR" && c !== "CAD"))];
    const ranked = kind === "clothing" ? await selectScreened(pool, ctx, now) : await selectExtras(pool, ctx, kind, currency, userId, now);
    savePicks(userId, store.id, ranked, now, { exclusive: true });
    const status: StoreStatus = found.status === "ok" ? "ok" : found.status;
    setStatus(store.id, status, {
      lastRefreshedAt: now,
      lastError:
        found.status === "blocked"
          ? ranked.length
            ? `${store.name} blocks automated page reads, so these prices come from search results and aren't verified.`
            : `${store.name} didn't let Atelier read its product pages.`
          : !ranked.length && foreign.length
            ? `${store.name} lists prices in ${foreign.join(", ")}, not ${currency}, so it can't count against your budget (it may not sell in your country).${currency === "INR" && kind === "fragrance" ? " For designer perfume in India, try Nykaa Luxe or Tata CLiQ Luxury." : ""}`
            : found.status === "no_results"
              ? `No products on ${store.domain} matched this time.`
              : null,
    });
    return { storeId: store.id, status, picks: ranked.length };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`[stores] refresh ${store.domain} failed:`, msg);
    setStatus(store.id, "error", { lastError: msg.slice(0, 300), lastRefreshedAt: now });
    return { storeId: store.id, status: "error", picks: 0, error: msg };
  } finally {
    running.delete(key);
  }
}

/**
 * Free path: the store's Shopify catalogue, ranked against the wardrobe. Null when the store has no readable
 * catalogue (the caller then falls back to the AI search). Corrects the store's currency from the shop itself
 * (new .com stores default to CAD; Indian brands sell in INR).
 */
async function refreshFromCatalog(userId: string, store: typeof schema.stores.$inferSelect, ctx: UserCtx, deps: DiscoverDeps, now: number, pagesPerStore: number): Promise<RefreshOutcome | null> {
  if (!deps.catalog) return null;
  const kind = kindOf(ctx.kinds, store.domain);
  const wants = kind === "clothing" ? ctx.intent?.wants ?? [] : [];
  const cat = await deps.catalog(
    store.domain,
    kind !== "clothing"
      ? { wide: true, prefer: (title) => extraMatch(kind, title), currency: store.currency === "CAD" ? "CAD" : "INR" }
      : wants.length
        ? { wide: true, prefer: (title) => !!guessGroup(title) && intentMatch({ name: title, ...guessGroup(title)! }, wants) === "exact", currency: store.currency === "CAD" ? "CAD" : "INR" }
        : { currency: store.currency === "CAD" ? "CAD" : "INR" },
  );
  if (!cat) return null;
  if (cat === "throttled") {
    // Not a failure: Shopify is pacing requests from this Mac. Keep the picks already found and try next check.
    setStatus(store.id, "capped", { lastError: `${store.name} is limiting requests right now, so Atelier reads it again on the next check.`, lastRefreshedAt: now });
    return { storeId: store.id, status: "capped", picks: 0, error: "throttled" };
  }
  if (cat.currency !== store.currency) db.update(schema.stores).set({ currency: cat.currency }).where(eq(schema.stores.id, store.id)).run();
  let candidates: PickCandidate[];
  if ("products" in cat) {
    const toCandidates = (c: Extract<StoreCatalog, { products: unknown }>) =>
      catalogCandidates(c.products, {
        origin: c.origin,
        currency: c.currency,
        frame: ctx.frame,
        max: kind !== "clothing" || wants.length ? 250 : 80,
        bestSelling: c.bestSelling,
        only: kind !== "clothing" ? { match: (t) => extraMatch(kind, t), ...EXTRA_FILING[kind] } : undefined,
      });
    candidates = toCandidates(cat);
    // A store that sells much more than clothes (Nicobar: home, ceramics, candles) can have no clothing in its first
    // 60 products: read the department's collection, then the wider catalogue, before giving up.
    const clothing = (cs: PickCandidate[]) => cs.filter((c) => !["accessory", "jewellery", "watch", "bag"].includes(c.categoryGroup)).length;
    if (kind === "clothing" && clothing(candidates) < 6) {
      // The store's own clothing collections for your department first (from its collection list), then common names.
      const handles = ctx.frame === "feminine" ? ["women", "womens", "woman", "womenswear"] : ctx.frame === "masculine" ? ["men", "mens", "man", "menswear"] : ["clothing", "apparel"];
      for (const h of [`dept:${ctx.frame}:${store.currency === "CAD" ? "CAD" : "INR"}`, ...handles, "clothing"]) {
        const more = await deps.catalog(store.domain, { collection: h }).catch(() => null);
        if (more && more !== "throttled" && "products" in more) {
          const extra = toCandidates(more);
          if (clothing(extra) > clothing(candidates)) candidates = extra;
          if (clothing(candidates) >= 6) break;
        }
      }
      if (clothing(candidates) < 6 && !wants.length) {
        const wide = await deps.catalog(store.domain, { wide: true, currency: store.currency === "CAD" ? "CAD" : "INR" }).catch(() => null);
        if (wide && wide !== "throttled" && "products" in wide) {
          const extra = toCandidates(wide);
          if (clothing(extra) > clothing(candidates)) candidates = extra;
        }
      }
    }
  } else {
    // Sitemap path: read the newest product pages for real price and stock (same reader as the search path).
    const seeds: Seed[] = cat.pages.map((p) => ({ url: p.url, product: null, title: p.title }));
    const read = await readSeeds(seeds, { domain: store.domain, currency: cat.currency }, deps, { maxPages: pagesPerStore });
    if (read.status === "blocked" && !read.candidates.length) {
      setStatus(store.id, "capped", { lastError: `${store.name} is limiting requests right now, so Atelier reads it again on the next check.`, lastRefreshedAt: now });
      return { storeId: store.id, status: "capped", picks: 0, error: "throttled" };
    }
    candidates = read.candidates.filter((c) => fitsDepartment(c.name, ctx.frame));
  }
  // The catalogue is the store's whole view, so its selection replaces the store's picks; the sitemap path sees only
  // a few pages, so it re-scores the picks already found alongside them.
  const pool = "products" in cat ? candidates : [...candidates, ...activeAsCandidates(store.id, candidates)];
  const ranked = kind === "clothing" ? await selectScreened(pool, ctx, now) : await selectExtras(pool, ctx, kind, cat.currency, userId, now);
  savePicks(userId, store.id, ranked, now, { exclusive: true });
  const status: StoreStatus = ranked.length ? "ok" : "no_results";
  const none = kind === "clothing" ? `Nothing in stock on ${store.domain} fits your wardrobe right now.` : `No ${EXTRA_LABEL[kind].toLowerCase()} on ${store.domain} under your limit right now.`;
  setStatus(store.id, status, { lastRefreshedAt: now, lastError: ranked.length ? null : none });
  return { storeId: store.id, status, picks: ranked.length };
}

/**
 * Which stores are due now (and get marked refreshing so the UI shows it immediately). The AI caps apply only to
 * stores that need the AI search (see refreshStores): a store with a Shopify catalogue is read for free.
 */
export function planUserRefresh(userId: string, opts: { manual: boolean; storeId?: string }, now = Date.now()) {
  // Perfume encyclopedias (Fragrantica) aren't shops, and US-only sites can't serve an INR budget: never searched.
  const rows = db.select().from(schema.stores).where(eq(schema.stores.userId, userId)).all().filter((r) => !isReferenceSite(r.domain) && !notSoldIn(r.domain, r.currency));
  const caps = capsFromEnv();
  const plan = planRefresh(rows, 0, { ...caps, daily: Number.MAX_SAFE_INTEGER, perRefresh: Number.MAX_SAFE_INTEGER }, now, { manual: opts.manual, only: opts.storeId });
  return { rows, caps, plan };
}

/** Search the user's stores (all due ones, or one), within the caps. Never throws for one store's failure. */
export async function refreshStores(userId: string, opts: { manual: boolean; storeId?: string; deps?: DiscoverDeps } = { manual: false }, now = Date.now()): Promise<RefreshOutcome[]> {
  const { rows, caps, plan } = planUserRefresh(userId, opts, now);
  if (!plan.run.length) return [];
  const hasKey = Boolean(aiStatus({ text: aiPrefs(userId).text }).text);
  const deps = opts.deps ?? (await liveDeps());
  const ctx = await userContext(userId, now);
  // AI searches left for this run: the per-refresh and per-day caps count only stores that need the AI search.
  let aiLeft = Math.min(caps.perRefresh, Math.max(0, caps.daily - usedToday(userId, now)));
  const out: RefreshOutcome[] = [];
  let first = true;
  for (const id of plan.run) {
    const store = rows.find((r) => r.id === id)!;
    setStatus(id, "refreshing");
    if (!first && deps.catalog && !opts.deps) await deps.sleep(CATALOG_GAP_MS);
    first = false;
    const fromCatalog = await refreshFromCatalog(userId, store, ctx, deps, now, caps.pagesPerStore).catch(() => null);
    if (fromCatalog) {
      out.push(fromCatalog);
      continue;
    }
    if (!hasKey) {
      setStatus(id, "no_key", { lastError: null });
      out.push({ storeId: id, status: "no_key", picks: 0 });
      continue;
    }
    if (aiLeft <= 0) {
      setStatus(id, "capped", { lastError: `Today's store searches are used up. ${store.name} is searched again on the next check.` });
      out.push({ storeId: id, status: "capped", picks: 0 });
      continue;
    }
    aiLeft--;
    out.push(await refreshOne(userId, store, ctx, caps, deps, now));
  }
  return out;
}

/** Scheduler: every user with stores. */
export async function refreshAllUsers(): Promise<{ users: number; stores: number }> {
  const users = [...new Set(db.select({ userId: schema.stores.userId }).from(schema.stores).where(eq(schema.stores.paused, false)).all().map((r) => r.userId))];
  let stores = 0;
  // Each account's store search runs with that account's keys only (lib/ai/key-policy.ts).
  for (const u of users) stores += (await withAiUser(u, () => refreshStores(u, { manual: false }))).length;
  return { users: users.length, stores };
}

// ───────────── pick actions ─────────────

export class PickNotFoundError extends Error {}

function getPick(userId: string, pickId: string) {
  const p = db.select().from(schema.storePicks).where(and(eq(schema.storePicks.userId, userId), eq(schema.storePicks.id, pickId))).get();
  if (!p) throw new PickNotFoundError("That pick is gone. Refresh the page.");
  return p;
}

/** "Not for me": hidden, and its category + colour count against similar picks from now on. */
export function dismissPick(userId: string, pickId: string) {
  getPick(userId, pickId);
  db.update(schema.storePicks).set({ status: "dismissed" }).where(eq(schema.storePicks.id, pickId)).run();
}

/** Undo "Not for me". */
export function restorePick(userId: string, pickId: string) {
  getPick(userId, pickId);
  db.update(schema.storePicks).set({ status: "active" }).where(eq(schema.storePicks.id, pickId)).run();
}

/**
 * Into the wishlist: a wishlist item with the product link (so the twice-daily price check tracks it), the pick's
 * verified price history copied over, and the product photo saved locally when it can be downloaded.
 */
export async function wishlistPick(userId: string, pickId: string) {
  const p = getPick(userId, pickId);
  if (p.wishlistItemId) {
    const existing = db.select().from(schema.items).where(and(eq(schema.items.userId, userId), eq(schema.items.id, p.wishlistItemId))).get();
    if (existing) return existing;
  }
  const already = db.select().from(schema.items).where(and(eq(schema.items.userId, userId), eq(schema.items.sourceUrl, p.url))).get();
  if (already) {
    db.update(schema.storePicks).set({ status: "wishlisted", wishlistItemId: already.id }).where(eq(schema.storePicks.id, p.id)).run();
    return already;
  }
  const id = newId("itm");
  let originalImage: string | null = null;
  if (p.image?.startsWith("/demo/")) originalImage = p.image;
  else if (p.image) {
    try {
      const img = await safeFetch(p.image, { maxBytes: 15 * 1024 * 1024, timeoutMs: 10_000, accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8" });
      originalImage = await saveImage(userId, img.body, "original", id);
    } catch {
      originalImage = null; // the swatch stands in
    }
  }
  const store = db.select().from(schema.stores).where(eq(schema.stores.id, p.storeId)).get();
  const now = Date.now();
  const item = createItem(userId, {
    id,
    status: "wishlist",
    name: p.name,
    brand: p.brand,
    categoryGroup: p.categoryGroup,
    category: p.category,
    colors: p.colors,
    formality: p.formality,
    warmth: p.warmth,
    occasions: p.occasions,
    price: p.price,
    currency: p.currency,
    sourceUrl: p.url,
    originalImage,
    notes: store ? `Found on ${store.name} by store picks.` : null,
  });
  if (p.priceVerified && p.price != null) db.update(schema.items).set({ lastPrice: p.price, lastCheckedAt: now, priceTracking: true }).where(eq(schema.items.id, id)).run();
  const history = db.select().from(schema.storePickPrices).where(and(eq(schema.storePickPrices.pickId, p.id), eq(schema.storePickPrices.verified, true))).all();
  if (history.length) db.insert(schema.priceChecks).values(history.map((h) => ({ id: newId("pc"), itemId: id, price: h.price, currency: h.currency, checkedAt: h.checkedAt }))).run();
  db.update(schema.storePicks).set({ status: "wishlisted", wishlistItemId: id }).where(eq(schema.storePicks.id, p.id)).run();
  return item;
}
