"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { cn } from "@/components/ui/cn";

/**
 * Round "Me" button that opens the Me screen (/me): a small bust in a ring. An ink ring when you are on Me.
 * Always at least 44px to touch, whatever the drawn `size`.
 * <MeAvatarButton size={40} skinTone="#c99b7a" />
 */
type Props = { size?: number; skinTone?: string | null; className?: string };
export function MeAvatarButton(props: Props) {
  return (
    <Suspense fallback={<MeAvatarView {...props} active={false} />}>
      <MeAvatarLive {...props} />
    </Suspense>
  );
}

function MeAvatarLive(props: Props) {
  return <MeAvatarView {...props} active={usePathname().startsWith("/me")} />;
}

function MeAvatarView({ size = 40, skinTone, className, active }: Props & { active: boolean }) {
  return (
    <Link
      href="/me"
      aria-label="Me, your avatar and settings"
      aria-current={active ? "page" : undefined}
      className={cn("group relative grid shrink-0 place-items-center rounded-full", className)}
      style={{ width: Math.max(44, size), height: Math.max(44, size) }}
    >
      <span
        className={cn(
          "grid place-items-center overflow-hidden rounded-full bg-surface-2 ring-1 transition-[box-shadow,transform] duration-[var(--dur-quick)] ease-[var(--ease)] group-active:scale-95",
          active ? "ring-2 ring-ink" : "ring-line-strong group-hover:ring-control",
        )}
        style={{ width: size, height: size }}
      >
        <svg viewBox="0 0 40 40" width={size} height={size} aria-hidden className="translate-y-[3px]">
          <ellipse cx="20" cy="15.5" rx="5.4" ry="6.6" fill={skinTone || "var(--ink-3)"} />
          <path d="M20 23c-7.2 0-12 4.4-13 13h26c-1-8.6-5.8-13-13-13Z" fill="var(--ink-3)" opacity={skinTone ? 0.75 : 0.55} />
        </svg>
      </span>
    </Link>
  );
}
