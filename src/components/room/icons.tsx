import type { ReactNode, SVGProps } from "react";

/**
 * Atelier icon set. Inline SVG, 24px grid, 1.5px stroke, currentColor.
 *
 *   <HookIcon />                         decorative (aria-hidden), 24px
 *   <BellIcon size={20} />               any size; stroke stays 1.5px at 24px and scales with it
 *   <TrashIcon title="Delete" />         meaningful on its own (no visible label): gets role="img" + a name
 *   <ChevronIcon dir="left" />           one chevron, four directions
 *
 * Room objects (hook, hanger, ring, bell, curtain, ticket, mirror, garment bag) are custom glyphs drawn for
 * the fitting room. Everything else is a plain line icon. No emoji in UI.
 */
export type IconProps = Omit<SVGProps<SVGSVGElement>, "children"> & {
  /** Rendered width and height in px. Default 24. */
  size?: number;
  /** Accessible name. Omit for decorative icons next to a visible label (the default: aria-hidden). */
  title?: string;
};

function Icon({ size = 24, title, strokeWidth = 1.5, children, ...rest }: IconProps & { children: ReactNode }) {
  const a11y = title ? { role: "img" as const, "aria-label": title } : { "aria-hidden": true as const };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      {...a11y}
      {...rest}
    >
      {title && <title>{title}</title>}
      {children}
    </svg>
  );
}

const make = (name: string, body: ReactNode) => {
  const C = (p: IconProps) => <Icon {...p}>{body}</Icon>;
  C.displayName = name;
  return C;
};

/* ── Room objects ─────────────────────────────────────────────────────────────────────────── */

/** A wall hook: the thing a garment or a look hangs from. */
export const HookIcon = make("HookIcon", (
  <>
    <circle cx="12" cy="4.5" r="2" />
    <path d="M12 6.5v8a3.25 3.25 0 0 0 6.5 0V13" />
    <circle cx="18.5" cy="12.25" r="0.75" fill="currentColor" />
  </>
));

/** A clothes hanger: one garment. */
export const HangerIcon = make("HangerIcon", (
  <>
    <path d="M12 8.25V7.4c0-.6.4-1 1-1.3a1.9 1.9 0 1 0-2.9-1.6" />
    <path d="M12 8.25 3.3 14.6c-.8.6-.4 1.9.6 1.9h16.2c1 0 1.4-1.3.6-1.9L12 8.25Z" />
  </>
));

/** A curtain ring on the steel rail: navigation, a tab. */
export const RingIcon = make("RingIcon", (
  <>
    <path d="M3 6h18" />
    <circle cx="12" cy="11" r="5" />
  </>
));

/** A counter service bell: notifications. */
export const BellIcon = make("BellIcon", (
  <>
    <path d="M12 6.5V5" />
    <path d="M10.5 4.5h3" />
    <path d="M4.5 16.5a7.5 7.5 0 0 1 15 0" />
    <path d="M3 16.5h18" />
    <path d="M4.5 19.5h15" />
  </>
));

/** A drawn curtain on its rail: moving between rooms, reveal. */
export const CurtainIcon = make("CurtainIcon", (
  <>
    <path d="M3 4h18" />
    <path d="M5 4v16c1.5 0 3-.5 4-2 .6-1 .9-2.5 1-4V4" />
    <path d="M19 4v16c-1.5 0-3-.5-4-2-.6-1-.9-2.5-1-4V4" />
    <path d="M7.5 4v10M16.5 4v10" opacity={0.6} />
  </>
));

/** A paper hold ticket with a punched hole: prices and money. */
export const TicketIcon = make("TicketIcon", (
  <>
    <path d="M9.5 3.5h9a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1h-9L4.5 15V9l5-5.5Z" />
    <circle cx="8" cy="12" r="1.25" />
    <path d="M12.5 10h4M12.5 13h4M12.5 16h2.5" />
  </>
));

/** The arched mirror: images of you. */
export const MirrorIcon = make("MirrorIcon", (
  <>
    <path d="M6 21V10a6 6 0 0 1 12 0v11H6Z" />
    <path d="M9.5 10.5a2.5 2.5 0 0 1 2-2.4" opacity={0.7} />
    <path d="M4.5 21h15" />
  </>
));

/** A garment bag: trips and packing. */
export const GarmentBagIcon = make("GarmentBagIcon", (
  <>
    <path d="M12 4.5V3" />
    <path d="M9 6.5 12 4.5l3 2" />
    <path d="M7 6.5h10a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V7.5a1 1 0 0 1 1-1Z" />
    <path d="M12 9v9" />
    <path d="M10 18h4" />
  </>
));

/* ── Navigation ───────────────────────────────────────────────────────────────────────────── */

/** Today: the morning light. */
export const TodayIcon = make("TodayIcon", (
  <>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" />
  </>
));
/** Wardrobe: the hanger. */
export const WardrobeIcon = HangerIcon;
export const PlusIcon = make("PlusIcon", <path d="M12 5v14M5 12h14" />);
/** Plan: the appointment book. */
export const PlanIcon = make("PlanIcon", (
  <>
    <rect x="4" y="5" width="16" height="15" rx="1.5" />
    <path d="M4 9.5h16M8.5 3v4M15.5 3v4" />
    <path d="M8 13.5h3M8 16.5h6" />
  </>
));
/** Shop: a hold ticket on a string. */
export const ShopIcon = make("ShopIcon", (
  <>
    <path d="M5.5 8h13l-1 12h-11l-1-12Z" />
    <path d="M9 10V7a3 3 0 0 1 6 0v3" />
  </>
));

/* ── Plain line icons ─────────────────────────────────────────────────────────────────────── */

export const CloseIcon = make("CloseIcon", <path d="M6 6l12 12M18 6 6 18" />);
export const CheckIcon = make("CheckIcon", <path d="m5 12.5 4.5 4.5L19 7.5" />);

const CHEVRON_ROT = { right: 0, down: 90, left: 180, up: 270 } as const;
/** <ChevronIcon dir="left|right|up|down" /> (default right). */
export function ChevronIcon({ dir = "right", ...p }: IconProps & { dir?: keyof typeof CHEVRON_ROT }) {
  return (
    <Icon {...p}>
      <path d="m9.5 6 6 6-6 6" transform={`rotate(${CHEVRON_ROT[dir]} 12 12)`} />
    </Icon>
  );
}

export const CameraIcon = make("CameraIcon", (
  <>
    <path d="M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
    <circle cx="12" cy="13.25" r="3.5" />
  </>
));
export const SearchIcon = make("SearchIcon", (
  <>
    <circle cx="10.75" cy="10.75" r="6.25" />
    <path d="m15.5 15.5 5 5" />
  </>
));
export const FilterIcon = make("FilterIcon", (
  <>
    <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="8" cy="17" r="2" />
  </>
));
export const ThumbsUpIcon = make("ThumbsUpIcon", (
  <>
    <path d="M7.5 10.5V20H4.5a1 1 0 0 1-1-1v-7.5a1 1 0 0 1 1-1h3Z" />
    <path d="M7.5 10.5 11 3.75c1.4 0 2.5 1.1 2.5 2.5V9h5.1a2 2 0 0 1 2 2.3l-1.2 7a2 2 0 0 1-2 1.7H7.5" />
  </>
));
export const ThumbsDownIcon = make("ThumbsDownIcon", (
  <>
    <path d="M16.5 13.5V4h3a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1h-3Z" />
    <path d="M16.5 13.5 13 20.25c-1.4 0-2.5-1.1-2.5-2.5V15H5.4a2 2 0 0 1-2-2.3l1.2-7a2 2 0 0 1 2-1.7h9.9" />
  </>
));
export const RefreshIcon = make("RefreshIcon", (
  <>
    <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
    <path d="M19.5 4v4h-4" />
  </>
));
export const TrashIcon = make("TrashIcon", (
  <>
    <path d="M4 6.5h16M9.5 6.5V4.5h5v2" />
    <path d="M6 6.5 7 20h10l1-13.5" />
    <path d="M10 10.5v6M14 10.5v6" />
  </>
));
export const EditIcon = make("EditIcon", (
  <>
    <path d="M4 20h4.5L19.3 9.2a2.1 2.1 0 0 0-3-3L5.5 17 4 20Z" />
    <path d="m14.5 8 3 3" />
  </>
));
export const SettingsIcon = make("SettingsIcon", (
  <>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2.75v2.5M12 18.75v2.5M2.75 12h2.5M18.75 12h2.5M5.45 5.45l1.8 1.8M16.75 16.75l1.8 1.8M5.45 18.55l1.8-1.8M16.75 7.25l1.8-1.8" />
    <circle cx="12" cy="12" r="6.5" />
  </>
));

/* ── Weather (the colour of the light carries the mood; these carry the fact) ─────────────── */

export const SunIcon = make("SunIcon", (
  <>
    <circle cx="12" cy="12" r="4.25" />
    <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
  </>
));
export const CloudIcon = make("CloudIcon", <path d="M7 18.5h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.5 1.3A3.4 3.4 0 0 0 7 18.5Z" />);
export const RainIcon = make("RainIcon", (
  <>
    <path d="M7 14.5h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.5 1.3A3.4 3.4 0 0 0 7 14.5Z" />
    <path d="m8.5 17.5-1 2.5M12.5 17.5l-1 2.5M16.5 17.5l-1 2.5" />
  </>
));
export const SnowIcon = make("SnowIcon", (
  <>
    <path d="M7 14.5h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.5 1.3A3.4 3.4 0 0 0 7 14.5Z" />
    <path d="M8 18.5h.01M12 20h.01M16 18.5h.01M10 21.5h.01M14 21.5h.01" strokeWidth={2} />
  </>
));
export const MoonIcon = make("MoonIcon", <path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z" />);
export const WindIcon = make("WindIcon", (
  <>
    <path d="M3 9h11a2.75 2.75 0 1 0-2.75-2.75" />
    <path d="M3 13h15a2.75 2.75 0 1 1-2.75 2.75" />
    <path d="M3 17h6" />
  </>
));

/** Every icon by name, for the style page and pickers. */
export const ICONS = {
  hook: HookIcon,
  hanger: HangerIcon,
  ring: RingIcon,
  bell: BellIcon,
  curtain: CurtainIcon,
  ticket: TicketIcon,
  mirror: MirrorIcon,
  "garment bag": GarmentBagIcon,
  today: TodayIcon,
  wardrobe: WardrobeIcon,
  plus: PlusIcon,
  plan: PlanIcon,
  shop: ShopIcon,
  close: CloseIcon,
  check: CheckIcon,
  chevron: ChevronIcon,
  camera: CameraIcon,
  search: SearchIcon,
  filter: FilterIcon,
  "thumbs up": ThumbsUpIcon,
  "thumbs down": ThumbsDownIcon,
  refresh: RefreshIcon,
  trash: TrashIcon,
  edit: EditIcon,
  settings: SettingsIcon,
  sun: SunIcon,
  cloud: CloudIcon,
  rain: RainIcon,
  snow: SnowIcon,
  moon: MoonIcon,
  wind: WindIcon,
} as const;
