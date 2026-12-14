import type { IconProps } from "@/components/room/icons";

/**
 * Plain line icons for the Add screen that the room icon set does not have (1.5px stroke, 24px grid,
 * currentColor, aria-hidden unless titled). Candidates for room/icons.tsx.
 */
function Svg({ size = 24, title, children, ...rest }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      {...(title ? { role: "img", "aria-label": title } : { "aria-hidden": true })}
      {...rest}
    >
      {children}
    </svg>
  );
}

/** A stack of photos: many at once. */
export function PhotosIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="7" y="7" width="13" height="13" rx="2" />
      <path d="M4 16V6a2 2 0 0 1 2-2h10" />
      <path d="m7 17 3.5-3.5 2.5 2.5 2-2 5 5" />
      <circle cx="15.5" cy="11" r="1.2" />
    </Svg>
  );
}

/** Two chain links: a product link. */
export function LinkIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" />
    </Svg>
  );
}

/** A rod with three hangers: the rail view. */
export function RailIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M2.5 5.5h19" />
      <path d="M6 5.5v2.5L3.5 11h5L6 8M12 5.5v2.5L9.5 11h5L12 8M18 5.5v2.5L15.5 11h5L18 8" />
      <path d="M4.5 11v8h3v-8M10.5 11v6h3v-6M16.5 11v8h3v-8" />
    </Svg>
  );
}

/** Nine squares: the grid view. */
export function GridIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="4" y="4" width="4.5" height="4.5" rx="0.5" />
      <rect x="9.75" y="4" width="4.5" height="4.5" rx="0.5" />
      <rect x="15.5" y="4" width="4.5" height="4.5" rx="0.5" />
      <rect x="4" y="9.75" width="4.5" height="4.5" rx="0.5" />
      <rect x="9.75" y="9.75" width="4.5" height="4.5" rx="0.5" />
      <rect x="15.5" y="9.75" width="4.5" height="4.5" rx="0.5" />
      <rect x="4" y="15.5" width="4.5" height="4.5" rx="0.5" />
      <rect x="9.75" y="15.5" width="4.5" height="4.5" rx="0.5" />
      <rect x="15.5" y="15.5" width="4.5" height="4.5" rx="0.5" />
    </Svg>
  );
}
