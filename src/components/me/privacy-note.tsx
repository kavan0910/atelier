import { cn } from "@/components/ui/cn";

/** Where your photos live and when they leave this machine. A quiet aside under a hairline, not an alert. */
export function PrivacyNote({ className }: { className?: string }) {
  return (
    <div className={cn("flex gap-3 border-l-2 border-line-strong py-1 pl-4 text-small text-ink-2", className)}>
      <svg aria-hidden viewBox="0 0 24 24" className="mt-0.5 size-5 shrink-0 text-ink-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
        <rect x="5" y="10.5" width="14" height="10" rx="2" />
        <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
      </svg>
      <p>
        <strong className="font-medium text-ink">Your photos stay on this Mac.</strong> They are stored in Atelier&rsquo;s private data folder with location and
        camera details removed, and are never synced. Your photos are sent to an AI provider only to render your portrait, for a try-on or for a mirror
        check, and only to providers that do not train on or keep them. Your portrait is rendered by Gemini.
      </p>
    </div>
  );
}
