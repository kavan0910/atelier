# Atelier design system: the studio

Atelier is one person's closet and stylist in Toronto: what to wear today, what they own, what to buy next, in CAD.
The interface is a **photo studio**: a white to cool-grey sweep by day, graphite at night. The clothes and the
person are the only colour on screen. Chrome is ink on paper: editorial, exact, quiet.

Live reference: **`/dev/design`** (every token, type role, studio component and primitive, in both themes).

## Direction

- **Product:** one person's closet and stylist: today's looks, the wardrobe, what to buy.
- **Character:** editorial, exact, quiet confidence.
- **World:** a white / cool-grey photo studio; HUD marks of a camera viewfinder.
- **Moments:** Today's runway of looks (Lineup), the garment rail (HangerRail), the item page (FloatingProduct,
  GhostTitle, Orbit).
- **Signature:** the **numbered pin**: a square pin with a mono numeral that ties a garment in a photo to its row in
  a list (Pin + PinRow share the number). Plus **HUD crop corners** framing the stage.

Rules above everything:

1. **The clothes and the person supply the colour.** No hue accent. Primary actions are black by day and white at
   night. Status colours (ok, warn, danger) only where meaning needs them, always with a word or icon.
2. **The words are literal.** Labels say what things are. See "Copy".
3. **Mostly no boxes.** Separate with space and hairlines. Cards only for self-contained panels.

## Colour

Tokens live in `src/app/globals.css`, per theme: `:root, [data-theme="dark"]` (graphite), `[data-theme="light"]`
(white) and the same light block under `@media (prefers-color-scheme: light)` for System. `[data-theme]` works on a
subtree, for previews and for HUD over a dark photo (`Stage hudTheme="dark"`). Never write a hex in a component.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--canvas` | `#f3f4f6` | `#131416` | Page (`bg-canvas`) |
| `--surface` | `#ffffff` | `#1b1c1f` | Raised: sheets, panels, inputs |
| `--surface-2` | `#e8eaed` | `#25272b` | Sunken: hover, quiet asides |
| `--stage-top / -mid / -floor` | `#fff / #f1f2f4 / #e0e3e7` | `#2a2d32 / #1f2125 / #17181b` | The studio sweep (`.studio-stage`, `var(--stage)`) |
| `--ink` | `#0e0f11` | `#f2f3f5` | Primary text |
| `--ink-2` | `#3d4148` | `#b8bcc3` | Secondary text |
| `--ink-3` | `#5b6069` | `#9196a0` | Muted text, HUD labels, crop corners |
| `--line` / `--line-strong` | ink at 10% / 20% | ink at 10% / 20% | Hairlines (decorative) |
| `--control` | `#7a7f87` | `#747982` | Control borders: inputs, secondary buttons, chips (≥ 3:1) |
| `--primary` / `--primary-hover` / `--on-primary` | `#0e0f11` / `#2b2e33` / `#fff` | `#f2f3f5` / `#fff` / `#0e0f11` | Primary action |
| `--inverse` / `--on-inverse` | same as primary | same as primary | Selected chip, tooltip, selected pin in UI |
| `--ok` / `--warn` / `--danger` | `#22663f` / `#7a4d0c` / `#a3302a` | `#86c39b` / `#dcaa62` / `#ec8a80` | Status, with a word |
| `--pin` / `--on-pin` | `#fff` / `#0e0f11` | same | Pins on photos (theme-independent) |
| `--contact` | ink 30% | black 62% | Soft contact shadow under floating products |
| `--ghost` | ink 5% | white 6% | GhostTitle's ghost |
| `--scrim` | ink 32% | black 64% | Behind sheets |

Shadows: `--shadow-1` (lift), `--shadow-2` (panel), `--shadow-3` (sheet). Neutral, downward. The contact shadow is
`.contact-shadow` (a blurred radial ellipse). No glow, no glass except the header/tab bar blur.

### Contrast (WCAG), both themes

Enforced by `src/components/shell/theme.test.ts` (it parses `globals.css`, resolves aliases, and fails on any miss)
and shown live on `/dev/design`.

| Pair | Minimum | Light | Dark |
|---|---|---|---|
| ink on canvas / surface-2 | 12 / 10 | 17.4 / 15.9 | 16.6 / 13.5 |
| ink-2 on canvas / surface-2 | 7 / 6 | 9.3 / 8.5 | 9.7 / 7.9 |
| ink-3 on canvas / surface / surface-2 | 4.5 | 5.7 / 6.3 / 5.2 | 6.2 / 5.7 / 5.0 |
| ink-3 on stage top / mid / floor | 4.5 | ≥ 4.7 | ≥ 4.5 |
| control on every surface and stage | 3 | ≥ 3.0 | ≥ 3.0 |
| primary on every surface | 4.5 | ≥ 15.9 | ≥ 13.5 |
| on-primary on primary / hover | 7 / 4.5 | 19.2 / 13.6 | 17.3 / 19.2 |
| ok / warn / danger on every surface | 4.5 | ≥ 5.2 | ≥ 5.0 |

The test also checks the studio stays neutral: surfaces, stage, ink, control and primary have HSL saturation ≤ 16%
and nothing warm and coloured (the old "no gold" rule, generalised).

### Token mapping (old names still work)

Screens not yet migrated use the dressing-room names. They are aliases in the shared `:root, [data-theme]` block,
so they resolve per theme. **Use the new names in new work.**

| Old | Now points at | Old | Now points at |
|---|---|---|---|
| `--room` | `--canvas` | `--brass`, `--brass-2` | `--primary`, `--primary-hover` |
| `--wall` | `--surface` | `--on-brass` | `--on-primary` |
| `--wall-2` | `--surface-2` | `--brass-line` | `--control` |
| `--seam`, `--seam-strong` | `--line`, `--line-strong` | `--rod` | `--ink-2` |
| `--ivory`, `-2`, `-3` | `--ink`, `-2`, `-3` | `--oak` | `--ink-3` |
| `--shadow-cast`, `-cast-lg` | `--shadow-1`, `--shadow-2` | `--shadow-sheet(-side)` | `--shadow-3` |
| `--shadow-press`, `-rail`, `-curtain`, `--sheen` | none | `--radius-plaque`, `--radius-arch` | `--radius-pin`, `--radius-panel` |
| `--ease-curtain`, `-spot`, `-press` | `--ease` | `--velvet*`, `--paper*`, `--spot-*` | kept as literals (flat graphite / white / neutral) |

All Tailwind utilities for the old names (`bg-room`, `text-ivory-2`, `bg-brass`, `shadow-cast`, `rounded-arch`…)
still compile.

## Type

| Role | Font | Use |
|---|---|---|
| Display | **Archivo** 800 (variable, `wdth` axis), class `.display` | Item names, look names, page names. Sentence case or the item's own name. |
| Text | **Public Sans** | UI and reading. 16px base, 1.5. |
| Mono | **JetBrains Mono**, classes `.mono`, `.hud`, `font-mono` | Figures, numerals, metadata, HUD labels. Tabular, slashed zero. Uppercase only here, a few words. |

| Token | Size | Leading | Tracking |
|---|---|---|---|
| `text-hero` | 40 → 72px | 0.95 | -0.025em |
| `text-title` | 32 → 48px | 1.0 | -0.02em |
| `text-heading` | 24px | 1.15 | -0.005em |
| `text-subheading` | 18px | 1.3 | 0 |
| `text-body` | 16px | 1.5 | 0 |
| `text-small` | 14px | 1.45 | 0 |
| `text-plaque` | 13px | 1.3 | 0 |
| `text-meta` | 11px (mono) | 1.35 | 0.06em |
| `text-ghost` | 72 → 208px | 0.86 | (GhostTitle) |

`.hud` = mono 11px, 500, uppercase, 0.06em, ink-3. `.eyebrow` / `.plaque-text` are now the same HUD voice at 12px
(ink-2): keep them to a few words. Tracking is never negative below 24px.

## Shape, space, motion

- Radius: `rounded-pin` 2px (pins, HUD), `rounded-control` 6px (buttons, inputs, chips), `rounded-panel` 10px
  (thumbnails, sheets), `rounded-stage` 16px (the stage).
- Spacing: 4px grid: 4, 8, 12, 16, 24, 32, 48, 64, 96. Touch targets ≥ 44px. No horizontal page scroll.
- Easing: **one** CSS curve, `--ease: cubic-bezier(.22,1,.36,1)` (`ease-studio`); durations `--dur-press` 120ms,
  `--dur-quick` 180ms, `--dur-move` 360ms.
- Springs (`src/components/room/spring.ts`, re-exported from `@/components/studio`): anything you touch. Damping
  ratio + response, interruptible, start from the current value and velocity. Presets: `SPRINGS.ui` (1/0.35),
  `sheet` (0.85/0.32), `camera` (1/0.5), `lineup` (1/0.42), `flick` (0.82/0.45, only after a flick), `sway`
  (0.42/0.9), `swing` (legacy). Helpers: `project()` (momentum), `rubberband()`, `velocityTracker()`.
- Reduced motion: no blur, no glide, no sway; crossfades instead (via WAAPI so the global CSS kill switch doesn't
  remove them).

| Motion | Meaning | How |
|---|---|---|
| Studio cut (route change) | Another screen | Page dims 140ms (opacity), new page settles in from scale 1.012 + fade, 360ms. 2px ink progress rule if loading > 160ms. Reduced: 150ms crossfade. |
| Camera push-in | Look closer at this piece | `PushIn`: scale + pan springs (`camera`). Tap beside / Esc / close button to back out. |
| Lineup depth | This look is in focus | `Lineup`: scale, opacity, blur by distance; drag 1:1, flick with projection. |
| Orbit | Another product of this look | `Orbit`: the ring turns the shortest way (`lineup` spring). |
| Hanger sway | The rail is moving | `HangerRail`: lean against scroll velocity, swing back (`sway`). |
| Theme change | The light changed | Root view transition crossfade, 360ms (150ms reduced). |

## Components

### Studio (`@/components/studio`, new)

| Component | API (short) | Notes |
|---|---|---|
| `Stage` | `corners?`, `label?`, `labelAt?`, `meta?`, `metaAt?`, `metaHideOnPhone?`, `floor?`, `flush?`, `hudTheme?`, `as?` | Studio sweep backdrop, crop corners, HUD slots. Give it a height. |
| `CropCorners` | `inset?`, `size?` | Four crop marks, decorative. |
| `HudLabel` | `as?`, `tone?: "muted" \| "ink"`, `id?` | Mono uppercase label. |
| `MetaBlock` | `lines?: [k, v][]` | Tiny mono readout in a hairline box. |
| `Pin` | `n`, `label`, `x?`, `y?` (%), `selected?`, `onClick?` / `href?`, `tone?: "photo" \| "ui"`, `showLabel?` | 24px square, 44px hit area, mono numeral. Counter-scales inside `PushIn`. Accessible name "n, label". |
| `PinMark` | `n`, `selected?`, `tone?`, `size?` | The mark alone (thumbnails, legends). |
| `PinList` / `PinRow` | `PinRow n src/thumb name meta? detail? action? selected? onSelect?/href?` | "In this look". Same numbers as the pins. |
| `Lineup` | `label`, `index?`/`defaultIndex?`, `onIndexChange?`, `itemLabel?`, `spacing?`, `visible?` | Region with ←/→/Home/End; side items are inert, tap to centre. Bottom-aligned. |
| `ProgressStrip` | `count`, `index`, `labels?`, `onSelect?`, `label?` | 01–06 strip; current segment wide with its name. |
| `PushIn` | `focus: FocusRect \| null` (0–1 fractions), `onExit`, `maxScale?`, `exitLabel?` | `cameraFor(rect)` is exported for tests. |
| `FloatingProduct` | `src`/`children`, `alt?`, `float?` (off), `lift?`, `ratio?` | Cutout + contact shadow. |
| `GhostTitle` | `children`, `ghost?` (default: last word), `as?`, `size?: "md" \| "lg"`, `align?` | Container-query sized; never overflows at 360px. |
| `Orbit` | `items: {id, label, node}[]`, `selectedId`, `onSelect?`, `size?` | Give it a height. Back items are buttons "Show …". |
| `HangerRail` | `items: {id, name, src?, tag?, href?, swatch?}[]`, `label`, `itemWidth?`, `height?` | `<ul>` of links, native scroll + snap, ←/→. `HangerGlyph` exported. |
| `MetaGrid` | `rows: {label, value, note?}[]`, `columns?: 1 \| 2` | `<dl>` of mono facts. |

Positioning: Stage, Lineup, PushIn and Orbit are `relative` unless your `className` makes them `absolute` / `fixed`
/ `sticky` (`relativeUnless()` in `ui/cn.ts`).

### Primitives (`@/components/ui`, props unchanged)

- `Button` variants: `primary` (black/white), `secondary` (control outline), `ghost`, `danger` (danger outline with
  a word). Legacy `ink`, `outline` still map. Sizes sm 44 / md 48 / lg 56px, `rounded-control`.
- `Chip`: plain outline; selected = inverse fill (`aria-pressed`). `swatch` = small colour square. No rings.
- `Field`, `Input`, `Select`, `Textarea`, `inputClass()` (new): 48px, 16px text, control border, ink halo on focus.
- `Card`: use sparingly; hairline, no shadow. `Sheet`: surface, `shadow-3`, drag to dismiss on phones.
- `Spinner` (ink arc), `Eyebrow` (HUD label; `index` → two-digit mono square).

### Shell (`@/components/shell`)

- Desktop `DesktopNav`: wordmark (Archivo 800), text links (active: ink + 2px underline), **Add** (primary, still
  `aria-label="Add a piece"`), bell, Me. Sticky, canvas with blur; a hairline once scrolled.
- Phones: `MobileTopBar` (wordmark, bell, Me) and `BottomNav` → `StudioNav`: five tabs, active = ink + short ink rule
  above, Add = solid primary square. `RailNav` is a deprecated alias of `StudioNav`.
- Route transition: `StudioTransitionProvider` (alias `CurtainProvider`), `useStudioNav()` (alias `useCurtain()`),
  `TransitionLink`, `data-no-curtain` opt-out. Same API as before.

### Deprecated (`@/components/room`), still rendering

Kept with the same props, restyled for the studio, so unmigrated screens work. Migrate to:

| Old | New |
|---|---|
| `Spotlight` (now only a floor shadow) | `Stage` |
| `MirrorArch` (now a square studio frame with crop corners; still fine for portraits) | `Stage` or keep |
| `Plaque`, `Eyebrow index` | `HudLabel`, `PinMark` |
| `HangerCard` (now a stage tile, no hook) | `PinRow`, `FloatingProduct`, `HangerRail` |
| `HookGroup` (now a labelled grid with pin numbers) | `Pin` + `PinList` |
| `Ticket` (now mono price + struck-through old price) | mono figures (`PinRow detail`, `MetaGrid`) |
| `Rail` (no rod) | `HangerRail` for garments |
| `WaitingHook` (hairline section) | `HudLabel` + thumbnails |
| `velvet()`, `VELVET_FOLDS` (flat graphite), `HangerWire` (renders nothing), `useSwing` | remove |

Icons (`room/icons.tsx`) and springs (`room/spring.ts`) are current.

## Copy

- Sentence case for headings, buttons and labels; uppercase only in short mono HUD labels.
- Say what it is or does: "Today's looks", "Add a piece", "In this look".
- No em or en dashes in UI copy. No filler, hype or figurative verbs.
- Numbers over adjectives: "-4°C, feels like -9°C", "$199, down 17%", "14 wears, $17.14 a wear".
- Empty states: one sentence on what to do next.
- Look tiers keep their literal names (Safe, Elevated, Wildcard).

## Icons

Inline SVG, 1.5px stroke, 24px grid, `currentColor`. No emoji.

## Dev notes

- Run the dev server with the data directory **outside the project** (e.g. a scratch dir). With
  `ATELIER_DATA_DIR=.design-data` inside the repo, Turbopack's watcher sees SQLite writes and the browser reloads
  in a loop (observed 2026-11-30; moving the data dir out fixed it).
