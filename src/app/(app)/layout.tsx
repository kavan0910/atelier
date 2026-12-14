import { BottomNav } from "@/components/shell/bottom-nav";
import { ImageCache } from "@/components/shell/image-cache";
import { StudioTransitionProvider } from "@/components/shell/curtain";
import { DesktopNav, MobileTopBar } from "@/components/shell/top-bar";

/**
 * Authenticated app shell: the studio. A minimal header (wordmark, nav, Add, bell, Me) on desktop; a slim top bar
 * and a bottom tab bar on phones; the studio cut between routes. Each screen owns its own <main>.
 * Scrolling is native (see components/shell/smooth-scroll.tsx for why Lenis is off).
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <StudioTransitionProvider>
      <div className="relative min-h-dvh bg-canvas pb-[calc(var(--nav-h)+env(safe-area-inset-bottom)+16px)] md:pb-0">
        <a
          href="#content"
          data-no-curtain
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-control focus:bg-primary focus:px-5 focus:py-3 focus:text-on-primary"
        >
          Skip to content
        </a>
        <DesktopNav />
        <MobileTopBar />
        <div id="content">{children}</div>
        <BottomNav />
        <ImageCache />
      </div>
    </StudioTransitionProvider>
  );
}
