"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, Suspense, useCallback, useContext, useEffect, useMemo, useRef, type ComponentProps, type ReactNode } from "react";
import { useReducedMotion } from "./motion-prefs";

/** Literal names for each top-level route (screen readers announce the destination). */
export const ROUTE_LABELS: Record<string, { label: string; index: string }> = {
  "/today": { label: "Today", index: "1" },
  "/wardrobe": { label: "Wardrobe", index: "2" },
  "/add": { label: "Add a piece", index: "3" },
  "/plan": { label: "Plan", index: "4" },
  "/shop": { label: "Shop", index: "5" },
  "/me": { label: "Me", index: "6" },
};

export function labelFor(path: string) {
  const root = "/" + (path.split(/[?#]/)[0].split("/")[1] ?? "");
  return ROUTE_LABELS[root] ?? { label: "Atelier", index: "" };
}

type TransitionApi = {
  /** Navigate with the studio cut: `navigate("/wardrobe")`. Falls back to router.push outside the provider. */
  navigate: (href: string, label?: string) => void;
  /** Play the cut without navigating (style page demo). */
  demo?: () => void;
};
const TransitionContext = createContext<TransitionApi | null>(null);

/** `const { navigate } = useStudioNav(); navigate("/wardrobe")`: programmatic navigation with the studio cut. */
export function useStudioNav(): TransitionApi {
  const router = useRouter();
  return useContext(TransitionContext) ?? { navigate: (href) => router.push(href) };
}
/** Kept name (the old curtain). Same API as useStudioNav. */
export const useCurtain = useStudioNav;

const pathOf = (href: string) => new URL(href, window.location.href).pathname;
const content = () => document.getElementById("content");
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

/**
 * The studio cut: the route transition. Like a cut between two camera setups: the current page dims quickly
 * (140ms, opacity only) while the next one loads, then the new page settles in with a small camera move
 * (scale 1.012 → 1 and fade, 360ms). A 2px ink progress rule runs along the top edge if loading takes longer.
 *
 * - Every same-origin <a>/<Link> click inside the provider is intercepted. Opt out with `data-no-curtain`.
 * - Never blocks input. A second click while one is pending simply re-targets (the latest destination wins).
 *   Back/forward navigate natively; if a cut is pending it still settles in.
 * - Reduced motion: no scale; a 150ms crossfade.
 * Exported as CurtainProvider (kept name) and StudioTransitionProvider.
 */
export function StudioTransitionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const reduced = useReducedMotion();
  const bar = useRef<HTMLDivElement>(null);
  const pendingFrom = useRef<string | null>(null);
  const outAnim = useRef<Animation | null>(null);
  const barTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fallback = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showBar = (on: boolean) => {
    const el = bar.current;
    if (!el) return;
    if (barTimer.current) clearTimeout(barTimer.current);
    barTimer.current = null;
    if (on) {
      barTimer.current = setTimeout(() => {
        el.style.opacity = "1";
        el.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(0.85)" }], { duration: 2400, easing: "cubic-bezier(0.1, 0.6, 0.2, 1)", fill: "forwards" });
      }, 160);
    } else {
      el.getAnimations().forEach((a) => a.cancel());
      el.style.opacity = "0";
    }
  };

  /** The new page arrives: settle in from wherever the dim got to. */
  const settle = useCallback(() => {
    if (fallback.current) clearTimeout(fallback.current);
    fallback.current = null;
    pendingFrom.current = null;
    showBar(false);
    const c = content();
    const from = c ? Number(getComputedStyle(c).opacity) || 0 : 0;
    outAnim.current?.cancel();
    outAnim.current = null;
    window.scrollTo(0, 0);
    if (!c) return;
    c.animate(
      reduced
        ? [{ opacity: Math.min(from, 0.4) }, { opacity: 1 }]
        : [
            { opacity: Math.min(from, 0.2), transform: "scale(1.012)" },
            { opacity: 1, transform: "none" },
          ],
      { duration: reduced ? 150 : 360, easing: EASE },
    );
  }, [reduced]);

  /** Dim the current page (opacity only), kept until the route commits. */
  const dim = useCallback(() => {
    const c = content();
    if (!c || outAnim.current) return;
    outAnim.current = c.animate([{ opacity: 1 }, { opacity: reduced ? 0.6 : 0.15 }], { duration: 140, easing: "ease-out", fill: "forwards" });
  }, [reduced]);

  const navigate = useCallback(
    (href: string) => {
      const dest = pathOf(href);
      if (dest === window.location.pathname && !pendingFrom.current) {
        router.push(href);
        return;
      }
      pendingFrom.current ??= window.location.pathname;
      dim();
      showBar(true);
      router.push(href);
      if (fallback.current) clearTimeout(fallback.current);
      // If the route never commits (error, redirect to the same page), restore the page anyway.
      fallback.current = setTimeout(settle, 4000);
    },
    [router, dim, settle],
  );

  const demo = useCallback(() => {
    dim();
    setTimeout(settle, 260);
  }, [dim, settle]);

  const onRoute = useCallback(
    (pathname: string) => {
      if (pendingFrom.current && pathname !== pendingFrom.current) requestAnimationFrame(settle);
    },
    [settle],
  );

  // Intercept internal link clicks app-wide.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || a.hasAttribute("download") || a.hasAttribute("data-no-curtain") || (a.target && a.target !== "_self")) return;
      const href = a.getAttribute("href");
      if (!href || href.startsWith("#")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname.startsWith("/api") || url.pathname === window.location.pathname) return;
      e.preventDefault();
      navigate(url.pathname + url.search + url.hash);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [navigate]);

  useEffect(
    () => () => {
      if (fallback.current) clearTimeout(fallback.current);
      if (barTimer.current) clearTimeout(barTimer.current);
    },
    [],
  );

  const api = useMemo(() => ({ navigate, demo }), [navigate, demo]);

  return (
    <TransitionContext.Provider value={api}>
      {children}
      <Suspense fallback={null}>
        <RouteWatcher onChange={onRoute} />
      </Suspense>
      <div
        ref={bar}
        aria-hidden
        className="pointer-events-none fixed inset-x-0 top-0 z-[90] h-[2px] origin-left bg-ink opacity-0 transition-opacity duration-[var(--dur-quick)]"
        style={{ transform: "scaleX(0)" }}
      />
    </TransitionContext.Provider>
  );
}
/** Kept name (the old curtain). */
export const CurtainProvider = StudioTransitionProvider;

/** Isolated so usePathname's possible suspension (cacheComponents + dynamic params) never blocks page content. */
function RouteWatcher({ onChange }: { onChange: (pathname: string) => void }) {
  const pathname = usePathname();
  useEffect(() => onChange(pathname), [pathname, onChange]);
  return null;
}

/**
 * Drop-in <Link> that always plays the studio cut (useful outside the app shell's click interception). Same props
 * as next/link.
 */
export function TransitionLink({ href, onClick, ...rest }: ComponentProps<typeof Link> & { href: string }) {
  const { navigate } = useStudioNav();
  return (
    <Link
      href={href}
      data-no-curtain
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        navigate(href);
      }}
      {...rest}
    />
  );
}
