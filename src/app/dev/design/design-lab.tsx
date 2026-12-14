"use client";
import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { CameraIcon, HangerCard, HookGroup, ICONS, MirrorArch, Plaque, PlusIcon, Ticket, TrashIcon, WaitingHook, WaitingThumb } from "@/components/room";
import { SPRINGS } from "@/components/room/spring";
import { useStudioNav } from "@/components/shell/curtain";
import { DesktopLinks, StudioNav } from "@/components/shell/rail-nav";
import { MeAvatarButton } from "@/components/shell/me-avatar-button";
import { Wordmark } from "@/components/shell/top-bar";
import { ThemeSetting } from "@/components/me/theme-setting";
import {
  FloatingProduct,
  GhostTitle,
  HangerRail,
  HudLabel,
  Lineup,
  MetaBlock,
  MetaGrid,
  Orbit,
  Pin,
  PinList,
  PinMark,
  PinRow,
  ProgressStrip,
  PushIn,
  Stage,
  type FocusRect,
} from "@/components/studio";
import { Button, Card, Chip, Eyebrow, Field, Input, Select, Sheet, Spinner, Textarea, cn } from "@/components/ui";

/* ── Contrast (WCAG 2.x), computed live from the CSS so the numbers can't drift from the tokens ── */
type RGBA = [number, number, number, number];
const parse = (v: string): RGBA => {
  const t = v.trim();
  if (t.startsWith("#")) {
    // #rgb, #rgba, #rrggbb, #rrggbbaa (the dev server minifies colours)
    const h = t.length <= 5 ? [...t.slice(1)].map((c) => c + c).join("") : t.slice(1);
    const [r, g, b, a = 255] = (h.match(/../g) ?? []).map((x) => parseInt(x, 16));
    return [r, g, b, a / 255];
  }
  const m = t.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[/,]\s*([\d.]+))?\s*\)/);
  return m ? [+m[1], +m[2], +m[3], m[4] ? +m[4] : 1] : [0, 0, 0, 1];
};
const over = ([r, g, b, a]: RGBA, bg: RGBA): RGBA => [r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a), 1];
const lum = (c: RGBA) =>
  c
    .slice(0, 3)
    .map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    })
    .reduce((acc, v, i) => acc + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a: RGBA, b: RGBA) => {
  const [x, y] = [lum(over(a, b)), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const SURFACES = ["canvas", "surface", "surface-2", "stage-floor"] as const;
type Token = { name: string; use: string; text?: boolean; control?: boolean; on?: string };
const COLOURS: { group: string; tokens: Token[] }[] = [
  {
    group: "Studio surfaces",
    tokens: [
      { name: "canvas", use: "Page" },
      { name: "surface", use: "Raised: sheets, panels" },
      { name: "surface-2", use: "Sunken: inputs, hover" },
      { name: "stage-top", use: "Studio sweep, top" },
      { name: "stage-mid", use: "Studio sweep, middle" },
      { name: "stage-floor", use: "Studio sweep, floor" },
    ],
  },
  {
    group: "Ink",
    tokens: [
      { name: "ink", use: "Primary text", text: true },
      { name: "ink-2", use: "Secondary text", text: true },
      { name: "ink-3", use: "Muted, HUD labels", text: true },
      { name: "control", use: "Control borders (≥ 3:1)", control: true },
      { name: "line-strong", use: "Hairline, strong" },
      { name: "line", use: "Hairline" },
    ],
  },
  {
    group: "Action",
    tokens: [
      { name: "primary", use: "Primary action", on: "on-primary" },
      { name: "primary-hover", use: "Primary hover", on: "on-primary" },
      { name: "inverse", use: "Selected chips, tooltips", on: "on-inverse" },
    ],
  },
  {
    group: "Status (always with a word)",
    tokens: [
      { name: "ok", use: "Clean, under budget", text: true },
      { name: "warn", use: "Rest period, near budget", text: true },
      { name: "danger", use: "Errors, over budget", text: true },
    ],
  },
];

const noop = () => () => {};
/** Every colour token as it resolves under one theme, read from a probe scoped with data-theme. */
function useTokens(theme: "light" | "dark"): Record<string, string> {
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  return useMemo(() => {
    if (!mounted) return {};
    const probe = document.createElement("div");
    probe.dataset.theme = theme;
    document.body.appendChild(probe);
    const cs = getComputedStyle(probe);
    const names = [...SURFACES, ...COLOURS.flatMap((g) => g.tokens.flatMap((t) => [t.name, t.on ?? ""]))].filter(Boolean);
    const out = Object.fromEntries(names.map((n) => [n, cs.getPropertyValue(`--${n}`).trim()]));
    probe.remove();
    return out;
  }, [mounted, theme]);
}

const GARMENTS = [
  { slug: "navy-blazer", name: "Navy blazer", meta: "Blazer · wool", tag: "$240" },
  { slug: "white-oxford-shirt", name: "White oxford shirt", meta: "Shirt · cotton", tag: "22×" },
  { slug: "cream-cable-knit", name: "Cream cable knit", meta: "Sweater · wool", tag: "9×" },
  { slug: "camel-overcoat", name: "Camel overcoat", meta: "Coat · wool", tag: "$410" },
  { slug: "olive-rain-shell", name: "Olive rain shell", meta: "Jacket · nylon", tag: "New" },
  { slug: "indigo-jeans", name: "Indigo jeans", meta: "Jeans · denim", tag: "31×" },
  { slug: "black-turtleneck", name: "Black turtleneck", meta: "Knit · merino", tag: "14×" },
  { slug: "beige-chinos", name: "Beige chinos", meta: "Trousers · cotton", tag: "12×" },
  { slug: "flannel-check-shirt", name: "Flannel check shirt", meta: "Shirt · flannel", tag: "6×" },
  { slug: "forest-knit-dress", name: "Forest knit dress", meta: "Dress · knit", tag: "3×" },
  { slug: "tan-loafers", name: "Tan loafers", meta: "Shoes · suede", tag: "18×" },
  { slug: "white-sneakers", name: "White sneakers", meta: "Shoes · leather", tag: "40×" },
];
const img = (slug: string) => `/demo/wardrobe/${slug}.svg`;

const SECTIONS = ["Colour", "Type", "Shape", "Motion", "Studio", "Primitives", "Shell", "Deprecated", "Icons", "Copy"];

export function DesignLab() {
  return (
    <main className="mx-auto max-w-[1240px] px-4 pb-32 pt-10 md:px-10 md:pt-16">
      <header className="max-w-3xl">
        <HudLabel>Atelier / design system</HudLabel>
        <GhostTitle size="lg" ghost="Studio" className="mt-6">
          The studio
        </GhostTitle>
        <p className="mt-6 max-w-2xl text-body text-ink-2">
          A white, cool-grey photo studio. The clothes and the person are the only colour; the chrome is ink. Every token, type role, studio
          component and primitive is here in both themes. Meaning and rules: docs/DESIGN.md.
        </p>
        <div className="mt-6">
          <p className="eyebrow mb-2">Theme</p>
          <ThemeSetting />
        </div>
        <nav aria-label="Sections" className="mt-6 flex flex-wrap gap-2">
          {SECTIONS.map((s) => (
            <a key={s} href={`#${s.toLowerCase()}`} data-no-curtain className="hud flex min-h-11 items-center rounded-control border border-line-strong px-3 hover:border-ink hover:text-ink">
              {s}
            </a>
          ))}
        </nav>
      </header>

      <Colour />
      <TypeSection />
      <Shape />
      <Motion />
      <Studio />
      <Primitives />
      <Shell />
      <Deprecated />
      <Icons />
      <Copy />
    </main>
  );
}

function Section({ id, n, title, intro, children }: { id: string; n: number; title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="mt-20 scroll-mt-20 border-t border-line pt-8 md:mt-28">
      <div className="flex items-baseline gap-4">
        <span className="mono text-[12px] text-ink-3">{String(n).padStart(2, "0")}</span>
        <h2 id={`${id}-h`} className="display text-title">
          {title}
        </h2>
      </div>
      {intro && <p className="mt-3 max-w-2xl text-ink-2">{intro}</p>}
      <div className="mt-8">{children}</div>
    </section>
  );
}

function Sub({ title, children, note }: { title: string; children: ReactNode; note?: ReactNode }) {
  return (
    <div className="mt-14 first:mt-0">
      <h3 className="hud text-ink">{title}</h3>
      {note && <p className="mt-1.5 max-w-2xl text-small text-ink-3">{note}</p>}
      <div className="mt-4">{children}</div>
    </div>
  );
}

/** Renders the same demo in the light and the dark studio, side by side (stacked with `stack`). */
function Both({ children, stack, className }: { children: ReactNode; stack?: boolean; className?: string }) {
  return (
    <div className={cn("grid gap-4", !stack && "lg:grid-cols-2")}>
      {(["light", "dark"] as const).map((t) => (
        <div key={t} data-theme={t} className={cn("min-w-0 rounded-panel border border-line bg-canvas p-4 text-ink md:p-5", className)}>
          <p className="hud mb-3">{t}</p>
          {children}
        </div>
      ))}
    </div>
  );
}

/* ── 01 Colour ────────────────────────────────────────────────────────────────────────────── */

function Colour() {
  return (
    <Section
      id="colour"
      n={1}
      title="Colour"
      intro="No hue accent. Black actions by day, white at night. Ratios are live WCAG contrast against canvas, surface, surface-2 and the stage floor: 4.5 is the floor for text, 3 for control borders. theme.test.ts enforces the same rules."
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <ThemeSwatches theme="light" title="Light: the white studio" />
        <ThemeSwatches theme="dark" title="Dark: the graphite studio" />
      </div>
      <Sub title="Old names still work" note="Unmigrated screens use the dressing-room names; each one now points at a studio token. Prefer the new names.">
        <div className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
          {[
            ["room", "canvas"],
            ["wall", "surface"],
            ["wall-2", "surface-2"],
            ["seam / seam-strong", "line / line-strong"],
            ["ivory / -2 / -3", "ink / -2 / -3"],
            ["brass / brass-2", "primary / primary-hover"],
            ["on-brass", "on-primary"],
            ["brass-line", "control"],
            ["rod", "ink-2"],
            ["oak", "ink-3"],
            ["velvet", "graphite (flat)"],
            ["shadow-cast / -lg", "shadow-1 / shadow-2"],
          ].map(([a, b]) => (
            <div key={a} className="flex items-baseline justify-between gap-3 border-b border-line py-2">
              <code className="mono text-[12px] text-ink-3">--{a}</code>
              <code className="mono text-[12px] text-ink">--{b}</code>
            </div>
          ))}
        </div>
      </Sub>
    </Section>
  );
}

function ThemeSwatches({ theme, title }: { theme: "light" | "dark"; title: string }) {
  const v = useTokens(theme);
  const ready = Object.keys(v).length > 0;
  return (
    <div data-theme={theme} className="rounded-panel border border-line bg-canvas p-4 text-ink md:p-5">
      <h3 className="text-body font-medium">{title}</h3>
      <div className="studio-stage mt-4 h-16 rounded-panel" aria-label="The studio sweep" role="img" />
      {COLOURS.map((g) => (
        <div key={g.group} className="mt-6">
          <p className="hud">{g.group}</p>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {g.tokens.map((t) => (
              <li key={t.name} className="overflow-hidden rounded-[6px] border border-line bg-surface">
                <div className="flex h-10 items-end justify-between px-3 py-1.5" style={{ background: `var(--${t.name})` }}>
                  {t.on && ready && (
                    <span className="mono text-[12px] font-medium" style={{ color: `var(--${t.on})` }}>
                      Aa {ratio(parse(v[t.on]), parse(v[t.name])).toFixed(1)}
                    </span>
                  )}
                </div>
                <div className="px-3 py-2">
                  <p className="flex items-baseline justify-between gap-2">
                    <code className="mono text-[12px] text-ink">--{t.name}</code>
                    <span className="mono truncate text-[11px] text-ink-3">{v[t.name]}</span>
                  </p>
                  <p className="mt-0.5 text-[13px] leading-snug text-ink-2">{t.use}</p>
                  {(t.text || t.control) && ready && (
                    <dl className="mt-2 grid grid-cols-4 gap-1">
                      {SURFACES.map((s) => {
                        const r = ratio(parse(v[t.name]), parse(v[s]));
                        const pass = r >= (t.control ? 3 : 4.5);
                        return (
                          <div key={s} className="rounded-[4px] px-1.5 py-1" style={{ background: `var(--${s})` }}>
                            <dt className="truncate text-[10px] text-ink-3">{s}</dt>
                            <dd className={cn("mono text-[12px]", pass ? "text-ink" : "text-danger")} style={t.text ? { color: `var(--${t.name})` } : undefined}>
                              {r.toFixed(1)}
                              {!pass && " fail"}
                            </dd>
                          </div>
                        );
                      })}
                    </dl>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/* ── 02 Type ──────────────────────────────────────────────────────────────────────────────── */

function TypeSection() {
  const rows: [string, string, ReactNode][] = [
    ["text-hero · display", "Archivo 800, 40→72px, -0.025em", <span key="h" className="display text-hero">Navy wool blazer</span>],
    ["text-title · display", "Archivo 800, 32→48px, -0.02em", <span key="t" className="display text-title">Today&rsquo;s looks</span>],
    ["text-heading · display", "Archivo 800, 24px", <span key="hd" className="display text-heading">In this look</span>],
    ["text-subheading", "Public Sans 500, 18px", <span key="s" className="text-subheading font-medium">Grey merino crew</span>],
    ["text-body", "Public Sans 400, 16px / 1.5", <span key="b" className="text-body">Warm enough for -4°C with the overcoat; the loafers stay dry under 20% rain.</span>],
    ["text-small", "Public Sans 400, 14px", <span key="sm" className="text-small text-ink-2">Worn twice this month. Last worn Tuesday.</span>],
    ["hud", "JetBrains Mono 500, 11px, uppercase, 0.06em", <span key="hud" className="hud">Look 01 · Office</span>],
    ["eyebrow", "JetBrains Mono 500, 12px, uppercase", <span key="e" className="eyebrow">Monday 30 November</span>],
    ["mono figures", "JetBrains Mono, tabular, slashed zero", <span key="m" className="mono text-[15px]">$240.00 · 14× · $17.14/wear · -4°C</span>],
  ];
  return (
    <Section
      id="type"
      n={2}
      title="Type"
      intro="Three voices. A heavy grotesk for names (items, looks, pages). A neutral sans for reading. A mono only for figures, numerals, metadata and HUD labels; uppercase only there. Headings are sentence case or the item's own name."
    >
      <div className="divide-y divide-line border-y border-line">
        {rows.map(([name, spec, sample]) => (
          <div key={name} className="grid gap-2 py-5 md:grid-cols-[220px_1fr] md:items-baseline">
            <div>
              <code className="mono text-[12px] text-ink">{name}</code>
              <p className="mt-0.5 text-[12px] text-ink-3">{spec}</p>
            </div>
            <div className="min-w-0 [overflow-wrap:anywhere]">{sample}</div>
          </div>
        ))}
      </div>
      <Sub title="GhostTitle" note="The item page's title: huge and heavy with a faint ghost behind. Sized from its container (cqi), so it never overflows, even at 360px.">
        <Both>
          <GhostTitle as="p" ghost="Blazer">
            Navy wool blazer
          </GhostTitle>
          <div className="mt-6 max-w-[320px] border-l border-dashed border-line-strong pl-3">
            <p className="hud mb-2">320px container</p>
            <GhostTitle as="p">Ivory chikankari kurta</GhostTitle>
          </div>
        </Both>
      </Sub>
    </Section>
  );
}

/* ── 03 Shape, space, shadow ──────────────────────────────────────────────────────────────── */

function Shape() {
  return (
    <Section id="shape" n={3} title="Shape, space, depth" intro="Square-cut. Pins and HUD marks are hard squares; controls are barely softened; the stage gets the largest radius. 4px spacing grid. Depth comes from the studio light: soft, neutral, downward.">
      <Sub title="Radius">
        <div className="flex flex-wrap gap-6">
          {[
            ["pin", "2px", "rounded-pin"],
            ["control", "6px", "rounded-control"],
            ["panel", "10px", "rounded-panel"],
            ["stage", "16px", "rounded-stage"],
          ].map(([n, v, c]) => (
            <div key={n} className="text-center">
              <div className={cn("size-20 border border-control bg-surface", c)} />
              <p className="mono mt-2 text-[12px]">{n}</p>
              <p className="mono text-[11px] text-ink-3">{v}</p>
            </div>
          ))}
        </div>
      </Sub>
      <Sub title="Space" note="4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 · 96. Touch targets ≥ 44px.">
        <div className="space-y-2">
          {[4, 8, 12, 16, 24, 32, 48, 64, 96].map((s) => (
            <div key={s} className="flex items-center gap-3">
              <span className="mono w-8 text-right text-[11px] text-ink-3">{s}</span>
              <span className="h-2 bg-ink" style={{ width: s }} />
            </div>
          ))}
        </div>
      </Sub>
      <Sub title="Depth" note="shadow-1 (lift), shadow-2 (panel), shadow-3 (sheet), and the contact shadow under floating products.">
        <Both>
          <div className="grid grid-cols-4 items-end gap-4">
            {["shadow-1", "shadow-2", "shadow-3"].map((s) => (
              <div key={s} className="text-center">
                <div className="h-16 rounded-panel bg-surface" style={{ boxShadow: `var(--${s})` }} />
                <p className="mono mt-2 text-[11px] text-ink-3">{s}</p>
              </div>
            ))}
            <div className="text-center">
              <div className="relative h-16">
                <span className="contact-shadow absolute inset-x-2 bottom-1 h-3" />
              </div>
              <p className="mono mt-2 text-[11px] text-ink-3">contact</p>
            </div>
          </div>
        </Both>
      </Sub>
    </Section>
  );
}

/* ── 04 Motion ────────────────────────────────────────────────────────────────────────────── */

function Motion() {
  const { demo } = useStudioNav();
  return (
    <Section
      id="motion"
      n={4}
      title="Motion"
      intro="One CSS curve, --ease cubic-bezier(.22,1,.36,1), for hovers, fades and entrances. Anything you touch runs on the springs in components/room/spring.ts: critically damped, interruptible, starting from the on-screen value. Bounce only after a flick. Reduced motion: crossfades, no blur."
    >
      <div className="grid gap-x-8 md:grid-cols-2">
        <MetaGrid
          rows={[
            { label: "--dur-press", value: "120ms" },
            { label: "--dur-quick", value: "180ms" },
            { label: "--dur-move", value: "360ms" },
            { label: "--ease", value: "cubic-bezier(.22,1,.36,1)" },
          ]}
        />
        <MetaGrid rows={Object.entries(SPRINGS).map(([k, v]) => ({ label: `SPRINGS.${k}`, value: `damping ${v.damping} · response ${v.response}` }))} />
      </div>
      <Sub title="Route transition: the studio cut" note="The page dims (140ms, opacity), the next one settles in with a small camera move (scale 1.012 → 1, 360ms). A 2px ink rule runs along the top while loading. useCurtain().navigate() and data-no-curtain still work.">
        <Button variant="secondary" onClick={() => demo?.()}>
          Play the studio cut
        </Button>
      </Sub>
    </Section>
  );
}

/* ── 05 Studio components ─────────────────────────────────────────────────────────────────── */

const LOOK_PINS: { n: number; name: string; meta: string; price: string; x: number; y: number; focus: FocusRect }[] = [
  { n: 1, name: "Navy wool blazer", meta: "Navy · wool", price: "$240", x: 44, y: 38, focus: { x: 0.33, y: 0.26, w: 0.34, h: 0.32 } },
  { n: 2, name: "Stone chinos", meta: "Stone · cotton", price: "$95", x: 54, y: 70, focus: { x: 0.38, y: 0.54, w: 0.24, h: 0.36 } },
  { n: 3, name: "Brown derbies", meta: "Brown · leather", price: "$180", x: 41, y: 90, focus: { x: 0.38, y: 0.84, w: 0.24, h: 0.12 } },
];

function Studio() {
  const [pin, setPin] = useState<number | null>(null);
  const [look, setLook] = useState(2);
  const [orbit, setOrbit] = useState(GARMENTS[0].slug);
  const lineup = GARMENTS.slice(0, 7);
  const sel = LOOK_PINS.find((p) => p.n === pin) ?? null;
  return (
    <Section id="studio" n={5} title="Studio components" intro={<>Import from <code className="mono text-[13px]">@/components/studio</code>. Each is small and documented in its file.</>}>
      <Sub title="Stage + Pin + PushIn" note="The stage with HUD crop corners, a MetaBlock and a HudLabel. Tap a pin: the camera pushes in to that piece (spring). Tap beside it or press Esc to back out. Pins stay 24px while zoomed.">
        <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
          <Stage
            className="aspect-[4/5] sm:aspect-[4/3] lg:aspect-auto lg:h-[560px]"
            label={
              <div>
                <HudLabel>Look 01</HudLabel>
                <p className="display mt-1 text-heading">Office</p>
              </div>
            }
            meta={<MetaBlock lines={[["look", "01/03"], ["temp", "-4°C"], ["status", "clean"]]} />}
            metaHideOnPhone
            hudTheme={pin ? "dark" : undefined}
          >
            <PushIn focus={sel?.focus ?? null} onExit={() => setPin(null)} className="absolute inset-0">
              <div className="absolute inset-y-0 left-1/2 aspect-[3/4] -translate-x-1/2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/demo/portrait/front.svg" alt="You in the office look" className="size-full object-contain" draggable={false} />
                {LOOK_PINS.map((p) => (
                  <Pin key={p.n} n={p.n} label={p.name} x={p.x} y={p.y} selected={pin === p.n} onClick={() => setPin(pin === p.n ? null : p.n)} />
                ))}
              </div>
            </PushIn>
            <p data-theme={pin ? "dark" : undefined} className="hud pointer-events-none absolute inset-x-0 bottom-4 z-[2] text-center">{pin ? "Tap beside the piece to zoom out" : "Tap a pin to see the piece"}</p>
          </Stage>
          <div>
            <HudLabel as="h4" tone="ink" id="in-look">
              In this look
            </HudLabel>
            <PinList aria-labelledby="in-look" className="mt-3">
              {LOOK_PINS.map((p) => (
                <PinRow
                  key={p.n}
                  n={p.n}
                  src={img(["navy-blazer", "beige-chinos", "tan-loafers"][p.n - 1])}
                  name={p.name}
                  meta={p.meta}
                  detail={p.price}
                  selected={pin === p.n}
                  onSelect={() => setPin(pin === p.n ? null : p.n)}
                  action={
                    <button type="button" aria-label={`Wear ${p.name} today`} className="grid size-11 place-items-center rounded-control text-ink-2 hover:bg-surface-2 hover:text-ink">
                      <PlusIcon size={18} />
                    </button>
                  }
                />
              ))}
            </PinList>
            <div className="mt-4 flex items-baseline justify-between">
              <span className="text-small text-ink-2">Whole look</span>
              <span className="mono text-[15px]">$515</span>
            </div>
            <Button block className="mt-3">
              Wear this look
            </Button>
          </div>
        </div>
      </Sub>

      <Sub title="Pin states" note="tone photo (fixed white/black, reads on any photo) and tone ui (follows the theme).">
        <Both>
          <div className="flex flex-wrap items-center gap-4">
            <div className="studio-stage relative flex h-24 w-56 items-center gap-1 rounded-panel px-2">
              <Pin n={1} label="Blazer" showLabel={false} />
              <Pin n={2} label="Chinos" selected />
            </div>
            <PinMark n={3} tone="ui" />
            <PinMark n={4} tone="ui" selected />
          </div>
        </Both>
      </Sub>

      <Sub title="Lineup + ProgressStrip" note="Drag or flick sideways, use ← / →, or tap a neighbour. Centre focus: scale, opacity and blur by distance. Reduced motion: no blur, crossfade.">
        <Both stack>
          <Stage className="pb-2 pt-12" corners>
            <Lineup label="Demo lineup" index={look} onIndexChange={setLook} itemLabel={(i) => lineup[i].name} className="h-[300px] md:h-[360px]">
              {lineup.map((g) => (
                <FloatingProduct key={g.slug} src={img(g.slug)} alt={g.name} ratio="5/6" className="w-[160px] md:w-[220px]" />
              ))}
            </Lineup>
            <div className="px-4 md:px-6">
              <ProgressStrip count={lineup.length} index={look} labels={lineup.map((g) => g.name)} onSelect={setLook} />
            </div>
          </Stage>
        </Both>
      </Sub>

      <Sub title="FloatingProduct + GhostTitle + MetaGrid + Orbit" note="The item page. The product floats over a soft contact shadow; the others in the look orbit behind it. Tap one to turn the ring.">
        <Both>
          <div className="grid gap-4 sm:grid-cols-2">
            <Orbit
              className="h-[280px]"
              size={0.62}
              items={GARMENTS.slice(0, 5).map((g) => ({ id: g.slug, label: g.name, node: <FloatingProduct src={img(g.slug)} alt={g.name} /> }))}
              selectedId={orbit}
              onSelect={setOrbit}
            />
            <div className="min-w-0">
              <HudLabel>{GARMENTS.find((g) => g.slug === orbit)?.meta}</HudLabel>
              <GhostTitle as="p" className="mt-2">
                {GARMENTS.find((g) => g.slug === orbit)?.name ?? ""}
              </GhostTitle>
              <MetaGrid
                className="mt-5"
                rows={[
                  { label: "Fabric", value: "Wool 80%, cashmere 20%" },
                  { label: "Care", value: "Dry clean" },
                  { label: "Wears", value: "14" },
                  { label: "Cost/wear", value: "$17.14" },
                ]}
              />
            </div>
          </div>
        </Both>
      </Sub>

      <Sub title="HangerRail" note="One long photographic rail. Scroll it fast and let go: the garments lean against the motion and swing back. Snap per hanger; a list of links.">
        <Both stack>
          <HangerRail label="Demo rail" items={GARMENTS.map((g) => ({ id: g.slug, name: g.name, src: img(g.slug), tag: g.tag, href: "#studio" }))} />
        </Both>
      </Sub>

      <Sub title="HUD pieces" note="CropCorners, HudLabel, MetaBlock.">
        <Both>
          <Stage className="flex h-36 items-center justify-between gap-4 px-8" floor={false}>
            <div>
              <HudLabel>Wardrobe</HudLabel>
              <p className="mono mt-1 text-[22px]">045</p>
            </div>
            <MetaBlock lines={[["pieces", "45"], ["laundry", "1"], ["value", "$6,420"]]} />
          </Stage>
        </Both>
      </Sub>
    </Section>
  );
}

/* ── 06 Primitives ────────────────────────────────────────────────────────────────────────── */

function Primitives() {
  const [open, setOpen] = useState(false);
  const [chips, setChips] = useState<string[]>(["Tops"]);
  const toggle = (c: string) => setChips((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]));
  return (
    <Section id="primitives" n={6} title="Primitives" intro={<>Import from <code className="mono text-[13px]">@/components/ui</code>. Props unchanged from before.</>}>
      <Sub title="Button" note="primary (black / white), secondary (outline), ghost, danger. Sizes sm 44, md 48, lg 56.">
        <Both>
          <div className="flex flex-wrap items-center gap-3">
            <Button>Wear this look</Button>
            <Button variant="secondary">Swap a piece</Button>
            <Button variant="ghost">Skip</Button>
            <Button variant="danger" icon={<TrashIcon size={16} />}>
              Delete piece
            </Button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button size="sm" icon={<CameraIcon size={16} />}>
              Take a photo
            </Button>
            <Button size="lg">Add a piece</Button>
            <Button loading>Saving</Button>
            <Button disabled variant="secondary">
              Disabled
            </Button>
          </div>
        </Both>
      </Sub>
      <Sub title="Chip" note="Plain. Selected = inverse fill, so state never depends on hue.">
        <Both>
          <div className="flex flex-wrap gap-2">
            {["Tops", "Bottoms", "Shoes", "Outerwear"].map((c) => (
              <Chip key={c} selected={chips.includes(c)} onClick={() => toggle(c)}>
                {c}
              </Chip>
            ))}
            <Chip swatch="#1f2a44" selected={chips.includes("Navy")} onClick={() => toggle("Navy")}>
              Navy
            </Chip>
            <Chip static size="sm">
              Static tag
            </Chip>
          </div>
        </Both>
      </Sub>
      <Sub title="Inputs" note="Field, Input, Select, Textarea, inputClass(). 48px, 16px text, control border, ink halo on focus.">
        <Both>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" hint="As on the label">
              <Input placeholder="Navy wool blazer" />
            </Field>
            <Field label="Category">
              <Select defaultValue="outer">
                <option value="outer">Outerwear</option>
                <option value="top">Top</option>
              </Select>
            </Field>
            <Field label="Price" error="Enter a price in CAD">
              <Input aria-invalid defaultValue="abc" />
            </Field>
            <Field label="Notes">
              <Textarea rows={2} placeholder="Runs small" />
            </Field>
          </div>
        </Both>
      </Sub>
      <Sub title="Card, Spinner, Sheet" note="Cards sparingly: the studio separates with space and hairlines.">
        <Both>
          <div className="flex flex-wrap items-start gap-4">
            <Card className="w-56">
              <p className="hud">Budget</p>
              <p className="mono mt-1 text-[22px]">$240 left</p>
              <p className="mt-1 text-small text-ink-2">Of $400 this month</p>
            </Card>
            <Card tone="sunken" pad="sm" className="w-40">
              <p className="text-small text-ink-2">Sunken</p>
            </Card>
            <Spinner size={24} />
            <Button variant="secondary" onClick={() => setOpen(true)}>
              Open a sheet
            </Button>
          </div>
        </Both>
        <Sheet open={open} onClose={() => setOpen(false)} title="Filters" description="Narrow the wardrobe.">
          <div className="flex flex-wrap gap-2">
            {["Tops", "Bottoms", "Shoes"].map((c) => (
              <Chip key={c} selected={chips.includes(c)} onClick={() => toggle(c)}>
                {c}
              </Chip>
            ))}
          </div>
          <Button block className="mt-6" onClick={() => setOpen(false)}>
            Show 24 pieces
          </Button>
        </Sheet>
      </Sub>
    </Section>
  );
}

/* ── 07 Shell ─────────────────────────────────────────────────────────────────────────────── */

function Shell() {
  return (
    <Section id="shell" n={7} title="Shell" intro="Minimal studio header on desktop (wordmark, text nav, Add, bell, Me). On phones a slim top bar and a five-tab bottom bar: the active tab is ink with a short rule above it; Add is a solid square.">
      <Both>
        <div className="flex items-center justify-between gap-2 border-b border-line pb-3">
          <Wordmark />
          <div className="hidden xl:block">
            <DesktopLinks path="/wardrobe" label="Demo header" />
          </div>
          <MeAvatarButton size={32} />
        </div>
        <div className="mx-auto mt-6 max-w-sm border-t border-line">
          <StudioNav path="/today" label="Demo tab bar" className="h-[var(--nav-h)]" />
        </div>
      </Both>
    </Section>
  );
}

/* ── 08 Deprecated room objects ───────────────────────────────────────────────────────────── */

function Deprecated() {
  return (
    <Section id="deprecated" n={8} title="Deprecated, still rendering" intro="The dressing-room components keep their props and render in the studio style until each screen migrates. Map: Spotlight → Stage, MirrorArch → Stage, Plaque → HudLabel, HangerCard → PinRow / FloatingProduct / HangerRail, HookGroup → Pin + PinList, Ticket → mono figures, Rail → HangerRail.">
      <Both>
        <div className="flex flex-wrap items-center gap-3">
          <Plaque n={2}>Measurements</Plaque>
          <Plaque>Waiting</Plaque>
          <Eyebrow index={3}>Step three</Eyebrow>
          <Ticket price="$139" was="$169" label="Deal" note="Down 18%" />
        </div>
        <HookGroup label="Elevated" className="mt-6">
          {GARMENTS.slice(0, 3).map((g) => (
            <HangerCard key={g.slug} size="sm" name={g.name} src={img(g.slug)} />
          ))}
        </HookGroup>
        <div className="mt-6 flex items-start gap-4">
          <MirrorArch className="w-32" ratio="3/4" caption="Front">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/demo/portrait/front.svg" alt="" className="size-full object-cover" />
          </MirrorArch>
          <WaitingHook title="In the wash" count={2} className="flex-1">
            <WaitingThumb src={img("white-oxford-shirt")} alt="" />
            <WaitingThumb src={img("indigo-jeans")} alt="" />
          </WaitingHook>
        </div>
      </Both>
    </Section>
  );
}

/* ── 09 Icons ─────────────────────────────────────────────────────────────────────────────── */

function Icons() {
  return (
    <Section id="icons" n={9} title="Icons" intro="Inline SVG, 1.5px stroke, 24px grid, currentColor. No emoji.">
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-8">
        {Object.entries(ICONS).map(([name, I]) => (
          <li key={name} className="flex flex-col items-center gap-2 border-t border-line py-4">
            <I size={24} />
            <span className="mono text-[10px] text-ink-3">{name}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/* ── 10 Copy ──────────────────────────────────────────────────────────────────────────────── */

function Copy() {
  return (
    <Section id="copy" n={10} title="Copy" intro="Unchanged from before: literal, sentence case, numbers over adjectives.">
      <MetaGrid
        rows={[
          { label: "Headings", value: "Sentence case, or the item's own name" },
          { label: "Uppercase", value: "Mono HUD labels only, a few words" },
          { label: "Numbers", value: "-4°C, feels like -9°C · $199, down 17%" },
          { label: "Dashes", value: "None in UI copy" },
          { label: "Empty states", value: "One sentence: what to do next" },
        ]}
      />
    </Section>
  );
}
