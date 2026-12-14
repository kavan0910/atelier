import { PlanIcon, PlusIcon, ShopIcon, TodayIcon, WardrobeIcon } from "@/components/room/icons";

/** The five destinations, in order. Add is the primary action. Labels are literal, sentence case. */
export const NAV = [
  { href: "/today", label: "Today", Icon: TodayIcon },
  { href: "/wardrobe", label: "Wardrobe", Icon: WardrobeIcon },
  { href: "/add", label: "Add", a11y: "Add a piece", Icon: PlusIcon, primary: true },
  { href: "/plan", label: "Plan", Icon: PlanIcon },
  { href: "/shop", label: "Shop", Icon: ShopIcon },
] as const;

export const activeIndex = (path: string) => NAV.findIndex((n) => path === n.href || path.startsWith(n.href + "/"));
