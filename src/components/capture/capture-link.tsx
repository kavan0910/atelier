import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";

/**
 * Entry point to the guided capture, for the Photos section on Me, the onboarding photo step and the Edit avatar
 * sheet. `from` sets where the capture screen's back link returns to.
 */
export function CaptureLink({ from, className, compact }: { from: "me" | "onboarding"; className?: string; compact?: boolean }) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-y border-line py-4", className)} data-testid="capture-link">
      <div className="min-w-0 flex-1 basis-56">
        <p className="display text-subheading text-ink">Capture all angles</p>
        <p className="mt-0.5 text-small text-ink-2">
          {compact
            ? "A guided head turn and body turn, so your sides and back look like you."
            : "A guided head turn and a slow body turn with your phone, so the portrait has a real photo of your profile, ears and back. Tracking runs on this device."}
        </p>
      </div>
      <Button href={`/me/capture?from=${from}`} variant="secondary" size="sm">
        Start capture
      </Button>
    </div>
  );
}
