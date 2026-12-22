# Build progress

Living checklist so any session can resume. Update the status in the same commit as the work.
Statuses: ⬜ todo · 🟨 in progress · ✅ done (verified) · ⚠️ done with known gaps.

## Phase 1 — Foundation & showpiece ✅ (commit d181984)

## Groundwork for Phases 2–4 ✅
- Schema: calendar_events, trips, push_subscriptions, notifications, job_runs, fx_rates; item price-tracking columns; settings for AI/try-on/push/deals
- `src/lib/ai/provider.ts` provider-neutral AI contract (Anthropic + Gemini + FASHN)
- `src/lib/server/scheduler.ts` + `jobs.ts` + `src/instrumentation.ts` background jobs
- `src/lib/notify` notification contract

## Workstreams
| ID | Workstream | Status |
|---|---|---|
| A | AI providers: Anthropic + Gemini routing, migrate all callers, AI settings | ✅ |
| B | Phase 2 realism: try-on, mirror check, garment textures | ✅ |
| C | Phase 3 context: calendar, seen-by, trip packing, Web Push + morning look, Plan screen | ✅ |
| D | Phase 4 money: price tracking, deals, INR/CAD budgets + FX, gap analysis, cost-per-wear/declutter, Shop screen | ✅ |
| E | Integration wiring (Today/Me), Playwright E2E, review, release tags | ✅ 80/80 E2E (desktop+mobile), 390 unit tests |

## Resume instructions
1. `git log --oneline` and this table show what landed.
2. Unfinished workstream → re-run it with the brief in its section of the session notes (docs/SPEC.md is the source of truth).
3. Always finish with: `npx tsc --noEmit && npx vitest run && npx next build`, then commit + push.

## Status: all four phases complete ✅
Releases: v0.1.0 (Phase 1) · v0.2.0 (Phase 2) · v0.3.0 (Phase 3) · v0.4.0 (Phase 4 + integration + E2E).

### Known gaps / next ideas
- Real AI paths are unit-tested with mocked SDKs only; first runs with real Gemini/Claude keys may need prompt tuning.
- Try-on with Gemini image editing is untested against a live key; FASHN status endpoint inferred from docs.
- Trousers show a mirrored half of the photo on each leg; sleeves get colour only (no photo projection).
- Saved mirror checks have no history screen; planned outfits are stored as look copies (no dedicated column).
- Calendar day boundaries use the server's local time; fallback-inferred occasions aren't re-checked by AI later.
- The demo wardrobe is unisex, so the no-key heuristic stylist may mix menswear and womenswear pieces.

## Redesign: the fitting room (2026-11-29) ✅
Full visual redesign per `docs/DESIGN.md` (concept chosen by the owner). Foundation (tokens, Bodoni Moda + Public Sans,
`src/components/room/**`, primitives, brass-rail nav, interruptible velvet-curtain transition, `/dev/design` style page),
then every screen rebuilt in parallel: Today + dark 3D stage, Wardrobe/Add/Review, Plan/Shop, Login/Onboarding/Me/Try-on/Mirror.
Motion follows the apple-design skill (pointer-down feedback, springs in `room/spring.ts`, 1:1 drags). Server copy follows the
unslop rules (`src/lib/copy.ts`: `OUTPUT_COPY_RULE` in prompts, `plainCopy()` on model output). Legacy alias tokens removed.
Verified: tsc, eslint, 400 unit tests, build, 80/80 E2E, manual Playwright pass on the production build.
Follow-ups done: each wishlist piece appears once (drops rail vs wishlist rail); THREE.Clock warning filtered via three.setConsoleFunction (`three/three-console.ts`, remove when fiber uses THREE.Timer).

## Photo-real portrait avatar (2026-11-29) ⚠️
The procedural 3D mannequin is gone. "Photo-real you": Gemini renders the user, from their own photos, wearing the look
from six angles; the viewer plays them as a turn you drag (docs/SPEC.md §6, owner approved sending face/body photos to
Gemini for this, §2).
- Generation: `src/lib/portrait/{angles,core,service,server}.ts`. Front first, other angles reference the front render.
  Prompt versioned (`PORTRAIT_PROMPT_VERSION`). Cache table `portraits` (schema push, no migration files). Gemini only
  (`generatePortrait` in `src/lib/ai/gemini.ts`, `GEMINI_PORTRAIT_MODEL`). Shared cap and in-flight guard with try-on
  (`ATELIER_RENDER_DAILY_LIMIT`, default 40; `TRYON_DAILY_LIMIT` still read).
- API: `GET/POST /api/portrait`. Viewer: `src/components/portrait/**` (turn math in `turn.ts`, drag in `turntable.tsx`,
  states in `portrait-stage.tsx`, data in `portrait-viewer.tsx`). Integrated on Today, Me, onboarding, See it on me.
- `/dev/stage` is now the portrait lab (procedurally drawn mannequin frames in `public/demo/portrait/`,
  regenerate with `node scripts/demo-portrait-frames.mjs`). The Wardrobe 3D rail stays (`components/three/`).
- Removed: avatar stage/canvas, mannequin, body, garments, garment geometry/texture/projection, stage environment,
  their tests, and `@react-three/drei`. Weather light moved to `components/room/light.ts`.
- Known gap: untested against a live Gemini key. Prompt wording, identity fidelity across angles, left/right angle
  naming and the backdrop colour match need a real run (bump `PORTRAIT_PROMPT_VERSION` after tuning).


## Shop: your stores (2026-11-29) ⚠️
The owner adds favourite shopping sites; Atelier finds pieces there that suit them at good prices (docs/SPEC.md §10).
- Lib: `src/lib/stores/{domain,query,discover,extract,rank,caps,robots,robots-cache,service,job,dto}.ts`; tables
  `stores`, `store_picks`, `store_pick_prices` (schema push). AI: `searchWeb` in the provider contract
  (`src/lib/ai/{anthropic,gemini,engine,json-answer}.ts`, task `shop`). Product extractor now reads list price (MRP) and
  availability. Job `store-picks` every 12h. Gemini image calls take `imageSize` (portrait renders ask for 2K).
- UI: "Your stores" on Shop (`store-section.tsx`, `pick-card.tsx`): add control + suggestion chips, a rail of picks per
  store with tickets, reason line, Add to wishlist / Open store page / Not for me (with undo), pause/remove, no-key,
  searching, blocked-site and empty states. E2E: add/remove a store, duplicate and private-address refusals, no-key state.
- Known gaps: untested against live keys and live store pages. Anthropic web search must be enabled for the org in the
  Console. Gemini grounding returns Google redirect links, resolved with one HEAD request each. Whether Myntra/Ajio
  serve product pages to the server fetcher (bot protection) is unverified; if not, picks show search-result prices
  marked not verified.

## Portrait zoom/play + Edit avatar (2026-11-29) ✅
Pinch / wheel / double-tap zoom (1x to 4x, 2K renders), pan with momentum, full-screen fitting mode with an angle
strip, "Turn around" autoplay. "Edit your avatar" replaces front/side/back photos, rebuilds, and offers Keep new /
Go back to previous (previous photos kept in `previous.json` until decided). The mirror pane stays dark in both themes.

## Live test with a real Gemini key (2026-11-29)
- Portrait: identity, outfit and lighting hold across all six angles (tested on an AI-generated fictional person).
  Left/right three-quarter views came out mirrored, so angles are now described by the picture edge they face
  (prompt v2) and a fast vision check flips any side/three-quarter render that faces the wrong way.
- Store picks: real searches work. Myntra and Ajio block page reads, so their prices stay "not verified"; Ajio still
  returns photos via search, Myntra picks fall back to a garment drawing. New "Shopping for: Men's / Women's / Both"
  setting (defaults from body frame); reasons use the colour named in the product title.
- E2E forces empty AI keys so a developer's `.env.local` never leaks into the suite.

## Toronto direction, Western defaults, guided capture (2026-11-30) ✅
- Owner: "too much Indian influence in design and recommendations"; sides of the portrait looked wrong.
- Visual: velvet/brass fitting room replaced by a Toronto dressing room (graphite/linen, ink-blue accent, charcoal
  felt curtain, blackened steel, oak hangers); Literata replaces Bodoni Moda; no ALL-CAPS tracked labels (DESIGN.md).
- Recommendations: Western by default; "Include Indian wear" setting (or 2+ owned ethnic pieces) brings ethnic
  wear back; Festive → Celebration; Western quiz, gaps, packing; CAD default, INR optional; Canadian/global stores;
  Western Toronto demo wardrobe.
- Guided capture (`/me/capture`): Face ID style head ring + 8-sector body turn, on-device MediaPipe, best frame per
  angle, review + retake; portrait renders use the closest real frame per angle (prompt v3).
- Needs the owner's phone (HTTPS, e.g. Tailscale) and Gemini to validate real side views.

## Cost: fewer, cheaper Gemini calls; cached renders (2026-11-30) ⚠️
Owner: "add cache of the rendered video and reduce the api call to gemini as much as possible and make it as cheap
as possible". docs/SPEC.md §6 "Cost".
- Avatar quality in Me > AI: Economy (default) / Best, with renders and estimated cost per look and per full turn.
  Plan in `src/lib/portrait/plan.ts`, costs in `src/lib/portrait/costs.ts`.
- Economy: front only on open (1K, portrait model); other angles on turn with `gemini-3.1-flash-lite-image` and lean
  references; right side mirrored with sharp (`src/lib/portrait/mirror.ts`); 2K re-make on zoom ("Sharpening").
  Cache keys of Best renders are unchanged, so earlier 2K renders stay valid.
- Coalescing in `renderPortrait` and `runTryOn`; engine-level answer cache for text calls (`src/lib/ai/cache-policy.ts`,
  `ai_cache`); cheap text model for tagger, outfit split, calendar and the facing check (256px, one call).
- Usage meter: `ai_usage` table (adapters report real token counts; `src/lib/ai/{usage,pricing,usage-summary,usage-store}.ts`),
  shown in Me. Calls are attributed to the user inside route handlers (`withAiUser`); background jobs are unattributed.
- `/sw.js` render cache (cache-first, 80 MB LRU, cleared on sign-out); the viewer registers it and preloads frames.
- Tests: `src/lib/portrait/cost.test.ts`, `src/lib/ai/usage.test.ts`.
- Needs a real key: lite-image quality for side/back angles with lean references, whether the 2K re-make stays
  identical to the 1K frame, real `usageMetadata` shapes for the price math, and the mirrored right side next to
  asymmetric outfits (a side part, a bag on one shoulder or a logo will appear flipped).

## Your best shape (2026-12-13) ⚠️
Owner request (first feature of the Slim AI reel), then reworked to use the owner's own uploaded front, left, right and back
photos. docs/SPEC.md §2 and §6.
- Lib: `src/lib/portrait/{best-shape,best-shape-copy,best-shape-photos,best-shape-service,ai-call}.ts` (prompt/key/ratio, photo
  store, flow, shared image call with plain errors and a distinct "declined" message). API: `mode: "best-shape"` on
  `/api/portrait`, photos on `/api/portrait/best-shape-photos`. UI: `src/components/portrait/best-shape.tsx` (photos step,
  tap-your-picture, wipe), opened from `PortraitViewer` (`bestShape` prop, on in Me) and the fitting mode.
- Tests: `src/lib/portrait/best-shape.test.ts`, `e2e/best-shape.spec.ts` (real upload and no-key path; stubbed render paths).
- Not built from the reel: body-fat % and health risk scores (a photo can't measure them honestly).
- Known gap: untested against a live Gemini key. Prompt wording, how strong the change is, whether the model accepts the photos, and how well side/back references help need a real run (bump `BEST_SHAPE_PROMPT_VERSION` after tuning).

## Try hairstyles (2026-12-13) ⚠️
Owner request: try popular hairstyles with AI, zoomed in on the face and hair, with a side-by-side comparison. docs/SPEC.md §2 and §6.
- Lib: `src/lib/portrait/{hairstyles,hair,hair-box,hair-source,hair-service}.ts` (catalog, prompt/key, crop geometry and zoom
  math, crop store, flow). API: `mode: "hair"` on `/api/portrait`, crop on `/api/portrait/hair-source`. UI:
  `src/components/portrait/{hair-styles.tsx,face-detect.ts}`, `loadFaceImageLandmarker` in `capture/vision.ts`; opened from
  `PortraitViewer` (`hairStyles` prop, on in Me) and the fitting mode.
- Tests: `src/lib/portrait/hair.test.ts`, `e2e/hair-styles.spec.ts` (real upload, fallback crop and no-key path; stubbed picker).
- Known gaps: not yet run against a real face or a live Gemini key. Face finding is proven only on the no-face fallback (the
  geometry is unit-tested; the MediaPipe call is the standard API); prompt wording, how faithfully the face is kept and how
  natural the styles look need a real run (bump `HAIR_PROMPT_VERSION` after tuning).
