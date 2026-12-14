/** App shell: the studio header and tab bar, the studio-cut route transition, theme and motion preferences. */
export { BottomNav } from "./bottom-nav";
export { DesktopNav, MobileTopBar, Wordmark } from "./top-bar";
export { StudioNav, DesktopLinks, RailNav, VELVET_FOLDS, velvet } from "./rail-nav";
export { MeAvatarButton } from "./me-avatar-button";
export { StudioTransitionProvider, CurtainProvider, TransitionLink, useStudioNav, useCurtain, ROUTE_LABELS, labelFor } from "./curtain";
export { SmoothScroll, useLenis } from "./smooth-scroll";
export { useReducedMotion, useCoarsePointer, useLowPower, detectLowPower } from "./motion-prefs";
/** Nav icons live in the room icon set; re-exported here for older imports. */
export { TodayIcon, WardrobeIcon, PlanIcon, ShopIcon, PlusIcon } from "@/components/room/icons";
