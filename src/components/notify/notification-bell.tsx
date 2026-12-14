"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/components/ui/cn";
import { BellIcon } from "@/components/room/icons";

type Notification = { id: string; kind: "deal" | "morning" | "calendar" | "system"; title: string; body: string; url: string | null; readAt: number | null; createdAt: number };

const KIND_LABEL: Record<Notification["kind"], string> = { deal: "Deal", morning: "Morning look", calendar: "Calendar", system: "Atelier" };

function ago(ms: number): string {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

/**
 * Notification centre: bell with unread count; opens a sheet with the latest 30 notifications and marks
 * them read. Polls every 60 s and on focus. Mount in the app shell (top bar).
 */
export function NotificationBell({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notification[] | null>(null);
  const [unread, setUnread] = useState(0);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { notifications: Notification[]; unread: number };
      setItems(data.notifications);
      setUnread(data.unread);
    } catch {
      /* offline — keep the last state */
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void load();
    const t = setInterval(load, 60_000);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  const openSheet = async () => {
    setOpen(true);
    await load();
    if (unread > 0) {
      await fetch("/api/notifications", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => null);
      setUnread(0);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={openSheet}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        className={cn(
          "group relative grid size-11 place-items-center rounded-full text-ivory-2 transition-[background-color,color] duration-150 hover:bg-wall-2 hover:text-ivory",
          unread > 0 && "text-ivory",
          className,
        )}
      >
        <span className="transition-transform duration-150 ease-[var(--ease-press)] group-active:translate-y-px group-active:scale-95">
          <BellIcon size={22} />
        </span>
        {unread > 0 && (
          <span className="tabular absolute right-0.5 top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-brass px-1 text-[11px] font-semibold leading-none text-on-brass ring-2 ring-room">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Notifications" description="Morning looks, deals and calendar reminders." side="right">
        {items == null ? (
          <div className="grid place-items-center py-10">
            <Spinner />
          </div>
        ) : items.length === 0 ? (
          <p className="py-10 text-center text-sm text-ivory-3">No notifications yet. Turn on the morning look in Me, under Notifications.</p>
        ) : (
          <ul className="divide-y divide-seam">
            {items.map((n) => {
              const body = (
                <div className="flex gap-3 py-4">
                  <span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-brass")} />
                  <div className="min-w-0 flex-1">
                    <p className="eyebrow flex justify-between gap-2">
                      <span>{KIND_LABEL[n.kind]}</span>
                      <span>{ago(n.createdAt)}</span>
                    </p>
                    <p className="mt-1 text-body font-medium leading-snug text-ivory">{n.title}</p>
                    {n.body && <p className="mt-1 text-sm text-ivory-2">{n.body}</p>}
                  </div>
                </div>
              );
              return (
                <li key={n.id}>
                  {n.url ? (
                    <Link href={n.url} onClick={() => setOpen(false)} className="-mx-2 block rounded-[10px] px-2 transition-colors hover:bg-wall-2">
                      {body}
                    </Link>
                  ) : (
                    body
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Sheet>
    </>
  );
}
