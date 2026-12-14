"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { cn } from "@/components/ui/cn";
import { PlusIcon } from "@/components/room/icons";
import { NotificationBell } from "@/components/notify/notification-bell";
import { MeAvatarButton } from "./me-avatar-button";
import { DesktopLinks } from "./rail-nav";
import { activeIndex, NAV } from "./nav-items";

/** The wordmark: the heavy grotesk, set small. Links to Today. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <Link href="/today" aria-label="Atelier, go to Today" className={cn("display inline-flex min-h-11 items-center text-[20px] tracking-[-0.01em] text-ink", className)}>
      Atelier
    </Link>
  );
}

/** Desktop: a minimal studio header. Wordmark · text nav · Add, bell, avatar. Sticky; a hairline once scrolled. */
export function DesktopNav() {
  return (
    <Suspense fallback={<DesktopNavView path="" />}>
      <DesktopNavLive />
    </Suspense>
  );
}

function DesktopNavLive() {
  return <DesktopNavView path={usePathname()} />;
}

function useScrolled() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 4);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return scrolled;
}

function DesktopNavView({ path }: { path: string }) {
  const scrolled = useScrolled();
  const onAdd = activeIndex(path) === NAV.findIndex((n) => "primary" in n);
  return (
    <header
      className={cn(
        "sticky top-0 z-40 hidden border-b bg-canvas/90 backdrop-blur-md transition-[border-color] duration-[var(--dur-quick)] md:block",
        scrolled ? "border-line" : "border-transparent",
      )}
    >
      <div className="mx-auto grid h-[var(--top-h)] max-w-[1440px] grid-cols-[1fr_auto_1fr] items-center px-8 lg:px-12">
        <Wordmark />
        <DesktopLinks path={path} />
        <div className="flex items-center justify-end gap-2">
          <Link
            href="/add"
            aria-label="Add a piece"
            aria-current={onAdd ? "page" : undefined}
            className="mr-2 inline-flex min-h-10 items-center gap-1.5 rounded-control bg-primary px-3.5 text-[14px] font-medium text-on-primary transition-[background-color,transform] duration-[var(--dur-quick)] hover:bg-primary-hover active:scale-[0.97]"
          >
            <PlusIcon size={16} strokeWidth={2} />
            Add
          </Link>
          <NotificationBell />
          <MeAvatarButton size={36} />
        </div>
      </div>
    </header>
  );
}

/** Phones: a slim in-flow top bar with the wordmark, the bell and Me. */
export function MobileTopBar() {
  return (
    <header className="flex items-center justify-between px-4 pt-[env(safe-area-inset-top)] md:hidden">
      <div className="flex h-14 w-full items-center justify-between">
        <Wordmark className="text-[19px]" />
        <div className="flex items-center gap-1">
          <NotificationBell />
          <MeAvatarButton size={32} />
        </div>
      </div>
    </header>
  );
}
