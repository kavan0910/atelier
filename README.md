# Atelier

Your wardrobe, styled. A personal wardrobe app with a photo-real portrait of you that you can turn around,
three looks for every occasion (Safe / Elevated / Wildcard), realistic AI try-on, a stylist that
learns your taste, calendar-aware planning, trip packing, and a shop that only nudges you towards
buys that are worth it.

Full spec: [`docs/SPEC.md`](docs/SPEC.md) · build log: [`docs/PROGRESS.md`](docs/PROGRESS.md)

## What's inside
| Phase | Highlights |
|---|---|
| **1 · Foundation** | Kinetic couture UI, 3D avatar from your measurements, add clothes 4 ways (photo, bulk, product link, outfit photo) with on-device background removal + AI tagging, wardrobe, Today's three looks with weather, feedback, laundry & rest periods, passkey login, guided first run |
| **2 · Realism** | "See it on me" AI try-on on your real photo, mirror-check critique, photo-real portrait avatar (Gemini renders you in each look from several angles) |
| **3 · Context** | Calendar (iCal) occasions, seen-by memory (no repeats in front of the same people), trip capsules + packing list, morning-look push notifications, Plan screen |
| **4 · Money** | Wishlist price tracking + deal alerts, separate INR & CAD budgets (or one converted), "this piece unlocks N looks", cost-per-wear & declutter, Shop screen |

## Stack
Next.js 16 · TypeScript · React Three Fiber · GSAP + Lenis · Tailwind v4 · SQLite (Drizzle) ·
Claude (Sonnet 5.5 / Haiku 5.5) and/or Gemini · Web Push · Vitest + Playwright

## Run locally
```bash
npm install
cp .env.example .env.local     # add ANTHROPIC_API_KEY and/or GEMINI_API_KEY (optional — see below)
npm run db:push                # creates ./data/atelier.db
npm run build && npm start     # http://localhost:3000  (or `npm run dev` while developing)
```
The first visit creates your (owner) account and starts the six-step first run. To explore with a ready-made
wardrobe first: `npx tsx scripts/seed-demo.ts --user <your user id>` (the id is in `data/atelier.db` → `users`).

### AI keys (all optional)
Put any of these in `.env.local`. One key is enough; without any, the app still works using built-in
rules, a heuristic stylist and manual tagging.

| Key | Used for |
|---|---|
| `GEMINI_API_KEY` | Gemini for styling/tagging **and** realistic try-on — a single Gemini key powers everything |
| `ANTHROPIC_API_KEY` | Claude Sonnet 5.5 (styling, critique, packing) + Haiku 5.5 (tagging) — no try-on |
| `FASHN_API_KEY` | Optional dedicated try-on service (tops, bottoms, one-pieces) |

With both text keys, Claude styles by default; switch per user in **Me → AI** or globally with
`AI_PROVIDER=anthropic|gemini`. Try-on uses Gemini or FASHN (`TRYON_PROVIDER` to force one). The photo-real
portrait avatar uses Gemini only (`GEMINI_PORTRAIT_MODEL` to override the model). `ATELIER_RENDER_DAILY_LIMIT` caps
try-on and portrait renders together, default 40/day (`TRYON_DAILY_LIMIT` still works). Gemini defaults are Stable-badged models (`gemini-3.8-flash`, `gemini-3.1-flash-image`);
override with `GEMINI_TEXT_MODEL` (e.g. `gemini-4-carbon`), `GEMINI_IMAGE_MODEL`.

#### Keeping the AI bill small
Every AI call is recorded (provider, task, model, size, tokens) and **Me → AI** shows this month's images, text
calls and an estimated cost. Answers and renders are reused whenever the inputs repeat, and identical requests in
flight share one call.

| Setting | Default | What it does |
|---|---|---|
| `ATELIER_PORTRAIT_QUALITY` | `economy` | Default avatar quality when the person hasn't picked one in Me (`economy` or `best`) |
| `GEMINI_PORTRAIT_MODEL` | image model | The portrait's front (the reference every other angle copies) |
| `GEMINI_PORTRAIT_ANGLE_MODEL` | `gemini-3.1-flash-lite-image` | Other angles in Economy (Best uses the portrait model) |
| `ATELIER_PORTRAIT_SIZE` | `1K` | Economy render size; a frame is re-made at 2K only when you zoom in on it |
| `ATELIER_PORTRAIT_MIRROR` | `1` | Economy makes the right side by flipping the left render (no call). `0` renders it |
| `ATELIER_PORTRAIT_PREFETCH` | `0` | `1` renders the front's neighbours ahead of time in Economy too (Best always does) |
| `ATELIER_PORTRAIT_LEAN_REFS` | `1` | Economy angles send only the front render plus the closest body and face photo |
| `GEMINI_CHEAP_MODEL` | `gemini-3.1-flash-lite` | Tagging, outfit split, calendar occasions and the portrait facing check (replaces `GEMINI_FAST_MODEL`) |
| `ATELIER_AI_CACHE` | `1` | `0` turns off the answer cache (`ai_cache` table) |
| `ATELIER_AI_PRICES` | built in | JSON to override the meter's price table, e.g. `{"gemini-3.1-flash-image":{"outImage":60}}` (`src/lib/ai/pricing.ts`) |

Rendered portrait and try-on frames are also kept on the device by the service worker (cache-first, up to 80 MB,
cleared on sign-out), so a look you've already turned plays instantly, even offline. After pulling this change,
run `npm run db:push` once (it adds `ai_usage` and `ai_cache`; the app also creates them if they're missing).

### Notifications (optional)
```bash
npx web-push generate-vapid-keys   # put both keys in .env.local as VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY
```
Push needs HTTPS (localhost is fine for testing). On iPhone, add Atelier to the Home Screen first, then enable
notifications in **Me → Notifications**. Background jobs (calendar sync every 3h, morning look, price checks every
12h) run inside the server process — the Mac must be awake; jobs catch up after sleep.

### Using it on your phone (Tailscale)
Run `npm start` on the Mac, then `tailscale serve --bg 3000` to get an HTTPS `*.ts.net` URL. Add that host to
`.env.local` so passkeys work on both:
```
RP_ID=localhost,<machine>.<tailnet>.ts.net
ORIGIN=http://localhost:3000,https://<machine>.<tailnet>.ts.net
```

## Tests
```bash
npm run typecheck && npm test          # 390 unit tests (rules engine, stylist evals, money, calendar, AI routing…)
npx next build && npm run test:e2e     # 80 Playwright tests, desktop + mobile, on a throwaway DB
```

## Privacy
Atelier runs on your own machine. Photos, measurements and the database live in `./data/`, which is
git-ignored; a pre-commit hook (`.githooks/`, enable with `git config core.hooksPath .githooks`)
blocks personal media and API keys from ever being committed. Images go only to the AI provider you
configure, and face/body photos only for try-on and mirror check. Development and tests use a
royalty-free demo wardrobe in `public/demo/`.

## Licence
MIT
