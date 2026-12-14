"use client";
import { useId, useState } from "react";
import { ChevronIcon } from "@/components/room";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import type { CalendarDTO } from "./types";
import { fieldClass } from "./dates";
import * as api from "./api";

const HOWTO = [
  {
    name: "Google Calendar",
    steps: [
      "On a computer, open calendar.google.com and go to Settings.",
      "Under Settings for my calendars, pick the calendar, then Integrate calendar.",
      "Copy Secret address in iCal format. It ends in basic.ics.",
    ],
  },
  {
    name: "Outlook or Microsoft 365",
    steps: [
      "Open Outlook on the web, then Settings, Calendar, Shared calendars.",
      "Under Publish a calendar, choose the calendar and Can view all details, then Publish.",
      "Copy the ICS link.",
    ],
  },
  {
    name: "Apple iCloud",
    steps: [
      "In the Calendar app, open the calendar's info (iPhone) or right-click it and choose Share Calendar (Mac).",
      "Turn on Public Calendar and copy the link. It starts with webcal://.",
      "Anyone with the link can read it, so only paste it here.",
    ],
  },
];

function ago(ms: number | null) {
  if (!ms) return "never";
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  const d = Math.round(m / 1440);
  return `${d} ${d === 1 ? "day" : "days"} ago`;
}

/** Calendar connections, as plain settings: connected iCal links (sync, remove) and a form to add one. */
export function Calendars({ calendars, onChange }: { calendars: CalendarDTO[]; onChange: (c: CalendarDTO[]) => Promise<void> | void }) {
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [howto, setHowto] = useState<number | null>(null);
  const urlId = useId();
  const labelId = useId();

  const add = async () => {
    setBusy("add");
    setMsg(null);
    try {
      const r = await api.addCalendar(url, label || undefined);
      setUrl("");
      setLabel("");
      setMsg(
        r.sync.ok
          ? { tone: "ok", text: `Connected. ${r.sync.events ?? 0} events in the next 14 days.` }
          : { tone: "err", text: `Saved, but the first sync failed: ${r.sync.error}` },
      );
      await onChange([...calendars, r.calendar]);
    } catch (e) {
      setMsg({ tone: "err", text: e instanceof Error ? e.message : "Couldn't add that calendar." });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-16">
      <div className="space-y-6">
        <div>
          <p className="hud m-0">Connected</p>
          {calendars.length === 0 && <p className="mt-2 border-y border-line py-4 text-small text-ink-2">No calendars connected yet.</p>}
          <ul className={calendars.length ? "mt-2 border-t border-line" : undefined}>
            {calendars.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-line py-4">
                <div className="min-w-0 flex-1">
                  <p className="m-0 text-[15px] font-medium text-ink">{c.label}</p>
                  <p className="mono m-0 truncate text-[11px] text-ink-3">{c.url}</p>
                  <p className={cn("m-0 mt-1 text-[13px]", c.lastError ? "text-danger" : "text-ink-2")}>
                    {c.lastError ?? `Synced ${ago(c.lastSyncedAt)}. Syncs every 3 hours.`}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={busy === `sync:${c.id}`}
                    onClick={async () => {
                      setBusy(`sync:${c.id}`);
                      try {
                        const r = await api.syncCalendar(c.id);
                        await onChange(calendars.map((x) => (x.id === c.id && r.calendar ? r.calendar : x)));
                      } finally {
                        setBusy(null);
                      }
                    }}
                  >
                    Sync
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-danger hover:text-danger"
                    aria-label={`Remove ${c.label}`}
                    loading={busy === `rm:${c.id}`}
                    onClick={async () => {
                      if (!window.confirm(`Disconnect ${c.label}? Its events are removed from the agenda.`)) return;
                      setBusy(`rm:${c.id}`);
                      try {
                        await api.removeCalendar(c.id);
                        await onChange(calendars.filter((x) => x.id !== c.id));
                      } finally {
                        setBusy(null);
                      }
                    }}
                  >
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <label htmlFor={urlId} className="hud block text-ink-2">
              iCal link
            </label>
            <input
              id={urlId}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="https:// or webcal://"
              className={cn(fieldClass, "mono text-[14px]")}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={labelId} className="hud block text-ink-2">
              Calendar label <span className="normal-case tracking-normal text-ink-3">(optional)</span>
            </label>
            <div className="flex gap-2">
              <input id={labelId} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Work, Family" className={fieldClass} />
              <Button type="submit" variant="primary" loading={busy === "add"} disabled={!url.trim()}>
                Connect
              </Button>
            </div>
          </div>
          {msg && (
            <p role={msg.tone === "err" ? "alert" : "status"} className={cn("text-small", msg.tone === "ok" ? "text-ok" : "text-danger")}>
              {msg.text}
            </p>
          )}
          <p className="text-[13px] leading-relaxed text-ink-3">
            Read only and private. The link stays on this computer, events are read again every 3 hours, and only event titles (never names) may be
            sent to the AI to guess dress codes.
          </p>
        </form>
      </div>

      <div>
        <h3 className="hud m-0">Where to find the link</h3>
        <ul className="mt-2 border-t border-line">
          {HOWTO.map((h, i) => {
            const open = howto === i;
            return (
              <li key={h.name} className="border-b border-line">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setHowto(open ? null : i)}
                  className="flex min-h-12 w-full items-center justify-between gap-3 py-3 text-left text-[15px] text-ink transition-colors duration-[var(--dur-quick)] hover:text-ink-2"
                >
                  {h.name}
                  <ChevronIcon dir={open ? "up" : "down"} size={18} className="shrink-0 text-ink-3" />
                </button>
                {open && (
                  <ol className="list-decimal space-y-1.5 pb-5 pl-5 text-small text-ink-2 marker:font-mono marker:text-ink-3">
                    {h.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
