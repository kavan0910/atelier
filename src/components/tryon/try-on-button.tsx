"use client";
import { useCallback, useEffect, useState } from "react";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { fetchTryOnStatus, type TryOnUsage } from "./api";
import { TryOnViewer } from "./try-on-viewer";

export type TryOnButtonProps = {
  itemIds: string[];
  title?: string;
  variant?: ButtonVariant;
  disabled?: boolean;
  className?: string;
};

/**
 * "See it on me": opens the full-screen viewer for the given look (your turning portrait, or the flat try-on).
 * Shows today's remaining renders. Disabled while new renders are off (Me > AI, off by default): a try-on calls the
 * paid image model. <TryOnButton itemIds={look.itemIds} title="Look 2, Elevated" />
 */
export function TryOnButton({ itemIds, title, variant = "ghost", disabled, className }: TryOnButtonProps) {
  const [open, setOpen] = useState(false);
  const [usage, setUsage] = useState<TryOnUsage | null>(null);
  const [off, setOff] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchTryOnStatus()
      .then((s) => {
        if (!alive) return;
        setUsage(s.usage);
        setOff(s.rendering === false);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const close = useCallback(() => setOpen(false), []);

  return (
    <>
      <Button
        variant={variant}
        onClick={() => setOpen(true)}
        disabled={disabled || off || itemIds.length === 0}
        className={className}
        aria-haspopup="dialog"
        title={off ? "Try-on is off. Turn on “Make new portraits and try-ons” in Me > AI." : undefined}
      >
        See it on me
        {off ? (
          <span className="mono ml-0.5 rounded-pin border border-line-strong px-1.5 py-0.5 text-[11px] text-ink-3">
            <span className="sr-only">, </span>off
          </span>
        ) : usage && (
          <span className="mono ml-0.5 rounded-pin border border-line-strong px-1.5 py-0.5 text-[11px] text-ink-3" title="Try-on renders left today">
            <span className="sr-only">, renders left today: </span>
            {usage.remaining}/{usage.limit}
          </span>
        )}
      </Button>
      <TryOnViewer open={open} onClose={close} itemIds={itemIds} title={title} onUsage={setUsage} />
    </>
  );
}
