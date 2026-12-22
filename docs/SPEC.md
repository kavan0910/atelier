# Atelier — Product Spec

> A personal, product-ready wardrobe app. It knows every piece you own and want, shows a photo-real
> portrait of you (that you can turn around) in a weather-lit fitting room, and recommends three looks for every occasion — with a
> realistic AI try-on and a stylist that learns your taste.

This spec is the outcome of a design interview (three rounds + wrap-up). Every decision below was
explicitly confirmed. Change it deliberately: update this file in the same commit as the change.

## 1. Audience & platform

| Decision | Choice |
|---|---|
| Audience | Single user (the owner) today, but **product-ready**: real auth, every row scoped by `userId`. |
| Platform | Responsive, **installable PWA**, mobile-first for daily use, desktop for the full showcase. |
| Hosting | Runs on the owner's Mac. Exposed to the phone over **Tailscale** (owner sets this up). |
| Repo | Public GitHub repo `kavan0910/atelier`, MIT licence. |

## 2. Privacy (non-negotiable)

- All personal data (photos, measurements, video, DB) lives in `ATELIER_DATA_DIR` (default `./data/`), which is **git-ignored**.
- `.githooks/pre-commit` blocks `data/`, `*.db`, `.env*`, media outside `public/demo` / `public/icons` / `docs/screenshots`, and API-key-shaped strings.
- Development, tests and screenshots use the **royalty-free demo wardrobe** in `public/demo/` — never real photos.
- Images may be sent only to AI providers that do not train on or retain data. Face/body images are sent **only** for try-on, mirror check and the portrait avatar.
- **Portrait avatar (owner-approved 2026-11-29):** body photos (front, side, back) and face photos may also be sent to Gemini's image model to render the photo-real portrait avatar (§6), under the same no-training / no-retention provider rules as try-on. Renders are stored in the user's data folder like try-on renders.
- Background removal runs **locally** (in-browser WASM), so plain clothing photos need not leave the device.
- **Your best shape (owner-approved 2026-12-13):** the owner's own best-shape photos (a full-length front photo, plus optional left, right and back photos), uploaded for this feature only, are sent to Gemini's image model to show the person at a healthier, fitter realistic shape (§6). They are stored in the person's own folder (`uploads/<user>/best-shape/`), separate from the avatar photos, are never shown to anyone else, and are sent only when the person asks for their best shape. Removing or replacing a photo deletes the pictures made from the old set. Same no-training / no-retention provider rules as portraits.
- **Try hairstyles (owner-approved 2026-12-13):** a crop of the person's own head and hair (cut on the server from the face photo they choose, or failing that the avatar's front photo, and only as a last resort the best-shape front photo) may be sent to Gemini's image model to show popular hairstyles on them (§6). The face is found on the device (MediaPipe, served by Atelier itself), so the full photo is never sent for this. The crop is stored in the person's own folder (`uploads/<user>/hair/`), is never shown to anyone else, and is sent only when the person taps a style. Replacing or deleting it deletes the pictures made from it. Same no-training / no-retention provider rules as portraits.
- **Guided capture (2026-11-30):** the Face ID style capture (`/me/capture`) tracks head and body angle **on the device** with MediaPipe (served by Atelier itself; the browser never contacts Google). Camera frames never leave the device during capture; only the frames the owner approves on the review screen are uploaded to their own data folder, then used like body photos for the portrait (Gemini, same rules as above).
- **Region and style (2026-11-30):** CAD first, INR optional; recommendations are Western by default, with Indian wear only when the owner switches it on or owns 2+ ethnic pieces.

## 3. Stack

Next.js 16 (App Router, TypeScript) · React Three Fiber (three.js, Wardrobe 3D rail) · GSAP + Lenis · Tailwind v4 ·
SQLite via Drizzle (better-sqlite3) · files on disk · passkey auth (WebAuthn) with password fallback ·
Web Push · Vitest + Playwright.

AI behind swappable adapters (`src/lib/ai/provider.ts`) — **works with an Anthropic key, a Gemini key, or both**
(`AI_PROVIDER=auto|anthropic|gemini`; per-user preference in settings). Defaults:
- **Claude Sonnet 5.5** (`claude-sonnet-5-5`) — stylist composition, mirror critique.
- **Claude Haiku 5.5** (`claude-haiku-5-5`) — bulk clothing auto-tagging.
- **Gemini** — equivalent text/vision tasks when chosen or when it's the only key (cheap tasks on `GEMINI_CHEAP_MODEL`); **Gemini image model for try-on and the portrait avatar** (`GEMINI_PORTRAIT_MODEL` for the front, `GEMINI_PORTRAIT_ANGLE_MODEL` for Economy angles).
- **FASHN** (optional) — dedicated try-on service. Try-on results cached. With only an Anthropic key, try-on is unavailable (Anthropic has no image output).
- Try-on and portrait renders share one daily cap per user (`ATELIER_RENDER_DAILY_LIMIT`, default 40; cache hits are free).
- Running-cost target: **$10–50 / month**. Cost model and usage meter: §6 "Cost".

## 4. Look & feel

- **Lando-style kinetic motion, couture-magazine look.**
- Palette: ivory `#F4EFE6`, ink `#121110`, signature accent **emerald `#0F6B4F`**.
- Type: Instrument Serif (display), Geist (UI), Geist Mono (labels).
- Signature moments: photo-real portrait you drag to turn · outfit swap dissolve/re-stitch ·
  oversized kinetic serif headlines · 3D clothing rail · emerald curtain page transitions ·
  weather-reactive stage (sun, rain, evening light) · `prefers-reduced-motion` + low-power mode.

## 5. Screens

| Screen | Purpose |
|---|---|
| **Today** | Your portrait in the mirror, weather, location, occasion. Swipe Safe / Elevated / Wildcard; the portrait re-dresses in the selected look; "See it on me" (turning portrait, compare, flat try-on); "Wore it". |
| **Wardrobe** | All items, filterable; editorial grid or 3D rail. Laundry state + cost-per-wear on each item. |
| **+ Add** | Camera, bulk upload, product link, outfit photo → swipe-to-confirm queue. |
| **Plan** | Calendar occasions, trip packing, outfit history, seen-by memory. |
| **Shop** | Wishlist, price drops, gap analysis, budget meters. |
| **Me** | Portrait (base portrait + regenerate), measurements, photos, taste profile, mirror check, settings. Opened by tapping the avatar button. |

Mobile: bottom bar Today · Wardrobe · **+** · Plan · Shop. Desktop: same sections, scroll-driven.

**First run (all steps skippable after the intro):** cinematic intro → measurements (with how-to guide) →
body + face photos (base portrait revealed once a front photo is added) → 2-minute style swipe quiz → bulk-add first 20+ items → first three looks.

## 6. The portrait you (photo-real)

Replaced the procedural 3D mannequin on 2026-11-29 (owner decision: "Photo-real you").

- **Portrait avatar**: Gemini's image model renders the real person, from their own photos, from six camera angles in
  turn order: front, three-quarter left, left side, back, right side, three-quarter right. The viewer plays them as a
  slow turn you drag (1:1 tracking, velocity projection, spring snap; arrows and ←/→ as alternatives; reduced motion
  swaps instantly). `src/lib/portrait/**`, `src/components/portrait/**`, `/api/portrait`.
- **Inputs**: front body photo (required); side/back body photos and face photos as identity references with stated
  roles; height and build from measurements as text hints. Look renders add the item cutouts in wearing order.
  With no look selected the *base portrait* shows the person in plain, well-fitting neutral clothes.
- **Consistency**: the front is always rendered first. Every other angle passes the finished front render as the
  canonical reference ("same person, same outfit, same lighting; rotate the camera") plus the identity photos.
- **Prompt**: photoreal lookbook photo; identity preserved exactly (no slimming, beautifying, ageing); garments exactly
  as the references; relaxed neutral pose; full body, same scale every angle; warm-charcoal studio backdrop with one
  soft overhead spotlight so the image blends into the MirrorArch; 3:4; no text or props. Versioned
  (`PORTRAIT_PROMPT_VERSION`), and the version is part of the cache key.
- **Cost** (2026-11-30, owner: "reduce the API calls to Gemini as much as possible and make it as cheap as
  possible"): renders are cached per (photos, measurements hint, captures, items, angle, prompt version, model, size).
  Avatar quality is a per-person setting in Me (`portraitQuality`, default `ATELIER_PORTRAIT_QUALITY` or Economy):
  - **Economy** (default): only the front renders automatically (portrait model, 1K). Other angles render when you
    turn to them, on `GEMINI_PORTRAIT_ANGLE_MODEL` (default `gemini-3.1-flash-lite-image`) at 1K with lean references
    (front render + the closest body and face photo; garment images only for the back). Side-right and
    three-quarter-right are the left renders flipped with sharp (no call; cached as `mirror:` rows that never count
    towards the cap). Zooming past about 2x on a 1K frame re-makes that one frame at 2K from itself ("Sharpening",
    separate cache entry, swapped in when decoded). Per look: 1 render; full turn: 4 (front, three-quarter left,
    left side, back) plus 2 facing checks.
  - **Best**: every angle on the portrait model at 2K, rendered separately; the front's two neighbours are
    prefetched. Per look: 3 renders; full turn: 6 plus 4 facing checks.
  - Facing check: only on rendered side and three-quarter frames, one call (no retry) to `GEMINI_CHEAP_MODEL` on a
    256px thumbnail.
  - No duplicate spend: identical concurrent requests share one call (a request that needs a front another request
    is making waits for it); a client retry finds the file and makes no call; a failed call stores nothing.
  - Shared daily cap and one-at-a-time guard with try-on (cache hits and mirrors are free).
- **Usage meter**: every AI call (provider, task, model, size, ok, tokens from the response's usage report) is a row
  in `ai_usage`; Me shows this month's images, text calls and an estimated cost from the price table in
  `src/lib/ai/pricing.ts` (`ATELIER_AI_PRICES` overrides). Estimates only; the provider bill is the truth.
- **Text answers**: identical text/vision requests (same model, prompt, image bytes, schema) are answered from the
  `ai_cache` table within a per-task TTL (tagging, outfit split, facing, calendar 30 days; critique, gap copy,
  packing, taste 7 days; stylist 1 day; store search never). Tagging, outfit split, calendar and the facing check
  run on the cheap model (`GEMINI_CHEAP_MODEL`, Claude Haiku); stylist, critique, packing, taste, gap and search
  keep the reasoning model.
- **On the device**: `/sw.js` keeps portrait and try-on render files cache-first (LRU, 80 MB), only real image
  responses, keyed by URL (which carries the person's own folder), cleared on sign-out. The viewer preloads every
  rendered frame of the current look.
- **Fallbacks**: no front photo → a line-drawn stand-in with a link to add photos; no Gemini key → your own front
  photo with a note; daily cap → the angles already rendered with a note. Never the old 3D mannequin.
- **"See it on me"**: opens on the turning portrait for the look, with a compare wipe against your original photo and
  the flat try-on on your photo (Gemini or FASHN) as a third view.
- **Your best shape** (2026-12-13, owner request; idea from the Slim AI reel; reworked the same day to use the owner's own
  uploaded photos): a "Your best shape"
  button under the portrait on Me, and in the full-screen fitting mode, opens a sheet. Step 1: the person adds their own
  photos (front required; left, right and back optional, for a more accurate result) in `uploads/<user>/best-shape/`
  (`best-shape-photos.ts`, `/api/portrait/best-shape-photos`; re-encoded with sharp, EXIF/GPS stripped, HEIC converted).
  Step 2: their front photo is the button ("Tap to see your best shape"). The model edits **that photo** (image 1) with
  the other photos as shape references (images 2 to 4), using `bestShapePrompt` (`best-shape.ts`): a little less body fat,
  more tone, better posture, same face/skin/height/bones/tattoos/pose/background/lighting and exactly the same clothing
  (bare stays bare); healthy, realistic and achievable, never bodybuilder-level, never thinner for someone underweight,
  little change for someone already fit, and the frame's own build type. The result keeps the photo's own shape
  (nearest of 9:16, 2:3, 3:4, 4:5, 1:1) and opens as a Now / Best shape wipe (`CompareSlider`) over the person's real
  photo, labelled an AI illustration, with Save image, Make another and Change photos. Own cache key (`best:` + hash of
  every photo's bytes, ratio, frame, hints, model, size, `BEST_SHAPE_PROMPT_VERSION`), stored in `portraits` with
  `itemKey = "best-shape"`, so it counts against the shared daily cap; same opt-in (`rendersOn`), one-at-a-time guard,
  coalescing and "failed call stores nothing" as portraits. A safety block gets its own message ("declined to edit this
  photo"). Removing or replacing a photo deletes the render files made from the old set (the rows stay, so the daily
  count can't be reset). API: `GET /api/portrait?mode=best-shape`, `POST /api/portrait { mode: "best-shape", regenerate? }`.
  No body-fat number or health scores: a photo can't measure them honestly.
- **Try hairstyles** (2026-12-13, owner request: try popular hairstyles zoomed in on the face and hair, compared side by side): a "Try hairstyles" button next to "Your best shape" (Me, and the
  fitting mode). The sheet takes the person's face photo (a close face photo first; they can add one there), finds the face
  on the device (`face-detect.ts`, MediaPipe FaceLandmarker in IMAGE mode), grows the face box to the whole head of hair
  (`hair-box.ts`: about 0.75 of the face's height above, 0.45 of its width each side, a little below the chin, 4:5, inside the
  photo; no face found: the top of the photo) and animates a spring zoom from the whole photo to that box (instant with
  reduced motion). The box (0..1, rounded to 0.01 so detector jitter doesn't miss the cache) goes to the server, which cuts
  the crop itself with sharp (`hair-source.ts`, 1536px max, metadata dropped). 24 popular styles in `hairstyles.ts` (13 men's,
  11 women's; men's first for a masculine frame, women's for a feminine one, all for neutral). Tapping a style renders only
  that style (`hairPrompt`: change only the hair; keep the face, eyebrows, beard, ears, skin, expression, clothing,
  background, lighting and framing; keep the natural hair colour, texture, density and hairline; a real cut, not a wig).
  Result: a Now / style wipe in the same zoomed framing, a Compare grid of every style tried (Now + each), Save image,
  Make another take, Use a different photo, Delete my hair photo. Own cache key (`hair:` + crop bytes, style id,
  `HAIR_PROMPT_VERSION`, model, size), stored in `portraits` as `itemKey = "hair:<id>"` (counts against the shared daily
  cap); Economy 1K; same opt-in, one-at-a-time guard, coalescing, "failed call stores nothing" and distinct "declined"
  message as best shape (`ai-call.ts`). API: `GET /api/portrait?mode=hair`, `POST /api/portrait { mode: "hair", styleId,
  regenerate? }`, `POST|DELETE /api/portrait/hair-source`.
- Video-based refinement: later phase.

## 7. Wardrobe

Scope: Western casual · Western office/formal · Indian everyday ethnic · Indian festive/wedding · activewear ·
footwear, accessories, watches, jewellery.

**Ingestion** (every route = local background removal + AI tags + user confirmation card):
1. Single item photo · 2. Bulk upload with swipe review queue · 3. Product link (image, name, brand, price → wardrobe or wishlist) · 4. Outfit/mirror photo split into multiple items.

**Tags** — every item: category, sub-category, colours (primary/secondary with hex), pattern, fabric,
warmth 1–5, formality 1–5, seasons, occasions, fit, brand, price + currency, purchase date, condition,
laundry state, wear count. Indian wear adds embellishment (zari, chikankari, mirror work, zardozi,
block print, …) and set membership (kurta + churidar + dupatta stay a set but remain mixable).
Accessories add metal tone and statement level.

## 8. Stylist engine

1. **Rules filter** (deterministic, unit-tested): weather/warmth, dress code/formality, clean, rested
   (cooldown), not seen by today's attendees.
2. **Claude composes** 3 looks — **Safe / Elevated / Wildcard** — from the candidates, each with a one-line why.
   Neutral voice, no persona.
3. **Feedback** (thumbs + reason, Wore it, skips) updates a written taste profile and pairing scores.
4. **Cold start**: swipe quiz on sample looks.

**Rest & laundry**: per-type cooldown defaults — tops 4 days, bottoms 2, outerwear/shoes/accessories 0,
festive 30 — editable per item. "Wore it" → items go to laundry (except no-wash types); "mark clean" tap
returns them; optional auto-clean after 3 days.

## 9. Context

Location from phone GPS (manual city override) · weather from Open-Meteo · occasions + attendees from
private iCal subscription links · seen-by memory · trip packing (destination + dates + forecast →
capsule) · morning Web Push (scheduler on the Mac; iOS requires home-screen install).

## 10. Shopping & money

- Wishlist from product links; price check twice daily.
- **Deal alert** when: drop ≥ 15% **or** below target price, **and** within remaining monthly budget,
  **and** on the wishlist or fills a gap.
- Currencies: **INR and CAD**. Default: **two separate monthly budgets** (one per currency; each item counts
  against its store's currency). Owner can switch to a single converted budget in settings.
- Gap analysis ("this one piece unlocks N new looks"), cost-per-wear, declutter suggestions.
- **Your stores** (2026-11-29): the owner adds shopping sites by name or URL ("Myntra", `myntra.com`; SSRF-checked,
  quick-add suggestions, nothing added automatically). Atelier runs one domain-restricted AI web search per store
  (Anthropic `web_search` with `allowed_domains`, or Gemini Google Search grounding; either key works) from the taste
  profile, top wardrobe gaps, colours that suit the skin tone/hair, fits, size labels and budget left. Only garment
  attributes, sizes and prices are sent: never photos, names or measurements. Each result page is read through the
  guarded fetcher (robots.txt, polite delay, 8s timeout; Myntra's embedded product JSON handled) for real price, MRP and
  stock; sold-out pieces are dropped; unreadable pages fall back to the search result, marked "price not verified".
  Picks are ranked on taste, colour, looks unlocked / pieces they go with, price vs budget, category norm and discount,
  minus near-duplicates and "Not for me" look-alikes, each with a one-line literal reason. Refreshed on demand and every
  12h, capped per refresh and per day (`ATELIER_STORE_AI_PER_REFRESH` 3, `ATELIER_STORE_AI_DAILY_LIMIT` 10,
  `ATELIER_STORE_SEARCHES_PER_CALL` 4, `ATELIER_STORE_PAGES_PER_STORE` 8). "Add to wishlist" moves a pick into the
  wishlist with its price history. `src/lib/stores/**`, `/api/shop/stores`, `/api/shop/picks`.

## 11. Build phases

| Phase | Scope |
|---|---|
| **1 — Foundation & showpiece** | UI shell + motion, auth, avatar (3D at first, now the photo-real portrait), onboarding, ingestion (4 routes), wardrobe browser, daily loop with weather, feedback, laundry/cooldown |
| **2 — Realism** | AI try-on, mirror check, garment textures on avatar |
| **3 — Context** | Calendar, seen-by memory, trip packing, morning push |
| **4 — Money** | Gap analysis, price tracking & deals, budgets, cost-per-wear & declutter |

Each phase ends with a tagged release (`v0.1.0`, `v0.2.0`, …).

## 12. Quality

- Vitest unit tests for the rules engine and pure logic.
- Playwright end-to-end tests: add item → get looks → Wore it.
- A small fixed stylist eval set to catch quality regressions.
- Royalty-free demo wardrobe for development and screenshots.

## 13. Workflow

Small commits pushed to `main` as each feature lands. README with setup + screenshots. Tailscale
deployment is done by the owner at the end.
