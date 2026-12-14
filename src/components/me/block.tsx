import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";

/**
 * One editorial block of the profile: a hairline, the block's name in the display face on the left (a column of its
 * own from md), the content on the right.
 */
export function Block({ id, title, lead, aside, children, className }: { id: string; title: string; lead?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-labelledby={id} className={cn("grid gap-6 border-t border-line pt-8 md:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] md:gap-12 md:pt-10", className)}>
      <div className="md:sticky md:top-[calc(var(--top-h,4rem)+1.5rem)] md:self-start">
        <div className="flex items-baseline justify-between gap-4">
          <h2 id={id} className="display text-heading text-ink">
            {title}
          </h2>
          {aside}
        </div>
        {lead && <p className="mt-2 max-w-[44ch] text-small text-ink-2">{lead}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
