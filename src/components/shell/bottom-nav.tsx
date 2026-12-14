"use client";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { StudioNav } from "./rail-nav";

/**
 * Phones: the tab bar fixed to the bottom (64px plus the safe area). Canvas with a hairline top edge and a light
 * backdrop blur so content scrolling under it stays legible.
 */
export function BottomNav() {
  // usePathname can suspend under cacheComponents on dynamic routes; render an inactive bar meanwhile.
  return (
    <Suspense fallback={<BottomNavView path="" />}>
      <BottomNavLive />
    </Suspense>
  );
}

function BottomNavLive() {
  return <BottomNavView path={usePathname()} />;
}

function BottomNavView({ path }: { path: string }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-canvas/90 backdrop-blur-md md:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
      <StudioNav path={path} className="mx-auto h-[var(--nav-h)] max-w-md px-1" />
    </div>
  );
}
