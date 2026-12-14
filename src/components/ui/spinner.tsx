import { cn } from "./cn";

/**
 * <Spinner size={20} label="Loading looks" />
 * A thin ring with an ink arc. `label` is announced to screen readers (default "Loading").
 * Under reduced motion the arc stays still; pair it with text for longer waits.
 */
export function Spinner({ size = 20, label = "Loading", className }: { size?: number; label?: string; className?: string }) {
  return (
    <span role="status" aria-label={label} className={cn("inline-block align-middle", className)} style={{ width: size, height: size }}>
      <svg viewBox="0 0 24 24" width={size} height={size} className="atelier-spin" aria-hidden>
        <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1.5" />
        <path d="M12 2a10 10 0 0 1 10 10" fill="none" stroke="var(--spinner-arc, var(--ink))" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </span>
  );
}
