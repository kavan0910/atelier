"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { inputClass } from "@/components/me/field";
import { currentSubscription, disablePush, enablePush, isIOS, pushSupport, registerServiceWorker, type PushSupport } from "./push-client";

type Config = { configured: boolean; publicKey: string | null; subscriptions: number; morningPush: { time: string; timezone: string } | null };

const UNSUPPORTED_COPY: Record<Exclude<PushSupport, { ok: true }>["reason"], string> = {
  insecure: "Notifications need a secure connection. Open Atelier over HTTPS (for example your Tailscale https:// address) or on localhost.",
  unsupported: "This browser doesn't support Web Push. Try Chrome, Edge, Firefox or Safari 16+.",
  "ios-not-installed": "On iPhone and iPad, notifications only work from the Home Screen app: tap Share, then “Add to Home Screen”, open Atelier from there, then enable notifications.",
};

/**
 * Push + morning-look settings: enable/disable push on this device, pick the morning time (timezone is
 * taken from this device), send a test. Mount in Me → Settings.
 */
export function PushSettings() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [support, setSupport] = useState<PushSupport | null>(null);
  const [subscribed, setSubscribed] = useState(false);
  const [time, setTime] = useState("07:30");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const s = pushSupport();
      const res = await fetch("/api/push", { cache: "no-store" }).then((r) => (r.ok ? (r.json() as Promise<Config>) : null)).catch(() => null);
      if (!alive) return;
      setSupport(s);
      setCfg(res);
      if (res?.morningPush?.time) setTime(res.morningPush.time);
      if (s.ok) {
        await registerServiceWorker();
        const sub = await currentSubscription();
        if (alive) setSubscribed(!!sub);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const run = async (key: string, fn: () => Promise<string | void>) => {
    setBusy(key);
    setMsg(null);
    try {
      const text = await fn();
      if (text) setMsg({ tone: "ok", text });
    } catch (e) {
      setMsg({ tone: "err", text: e instanceof Error ? e.message : "Something went wrong." });
    } finally {
      setBusy(null);
    }
  };

  const saveMorning = (on: boolean, t = time) =>
    run("morning", async () => {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const res = await fetch("/api/push/morning", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ morningPush: on ? { time: t, timezone } : null }),
      });
      const data = (await res.json()) as { morningPush: Config["morningPush"]; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Couldn't save.");
      setCfg((c) => (c ? { ...c, morningPush: data.morningPush } : c));
      return on ? `Morning look at ${t} (${timezone.replace(/_/g, " ")}).` : "Morning look turned off.";
    });

  const morningOn = !!cfg?.morningPush;

  const note = "border-l-2 border-line-strong py-1 pl-4 text-small text-ink-2";
  const code = "mono rounded-pin bg-surface-2 px-1 text-[12px] text-ink";

  return (
    <div className="space-y-5">
      <div>
        <h3 className="font-semibold text-ink">The morning look</h3>
        <p className="mt-1 text-small text-ink-2">A notification each morning with today&rsquo;s Safe look, chosen for your calendar and the weather.</p>
      </div>

      {support && !support.ok && <p className={note}>{UNSUPPORTED_COPY[support.reason]}</p>}
      {cfg && !cfg.configured && (
        <p className={note}>
          Push isn’t set up on the server yet. Run <code className={code}>npx web-push generate-vapid-keys</code> and add <code className={code}>VAPID_PUBLIC_KEY</code> and{" "}
          <code className={code}>VAPID_PRIVATE_KEY</code> to <code className={code}>.env.local</code>. Notices still appear under the bell.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-ink">This device</p>
          <p className="inline-flex items-center gap-1.5 text-small text-ink-3">
            <span aria-hidden className={subscribed ? "size-1.5 bg-ok" : "size-1.5 border border-ink-3"} />
            {subscribed ? "Receiving notifications" : "Not receiving notifications"}
          </p>
        </div>
        {subscribed ? (
          <Button variant="secondary" size="sm" loading={busy === "push"} onClick={() => run("push", async () => (await disablePush(), setSubscribed(false), "Notifications off on this device."))}>
            Turn off
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={!support?.ok || !cfg?.publicKey}
            loading={busy === "push"}
            onClick={() =>
              run("push", async () => {
                await enablePush(cfg!.publicKey!);
                setSubscribed(true);
                return "Notifications on.";
              })
            }
          >
            Enable
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3 border-t border-line pt-5">
        <label className="flex flex-col gap-1.5">
          <span className="text-small text-ink-2">Morning time</span>
          <input
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            onBlur={() => morningOn && time !== cfg?.morningPush?.time && saveMorning(true)}
            className={cn(inputClass, "w-36 mono")}
          />
        </label>
        <Button variant="secondary" size="sm" loading={busy === "morning"} onClick={() => saveMorning(!morningOn)}>
          {morningOn ? "Turn off" : "Turn on"}
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
        <p className="text-small text-ink-3">{isIOS() ? "Keep Atelier on your Home Screen to receive these." : "Check that it arrives on your lock screen."}</p>
        <Button
          variant="ghost"
          size="sm"
          loading={busy === "test"}
          onClick={() =>
            run("test", async () => {
              const res = await fetch("/api/push/test", { method: "POST" });
              const data = (await res.json()) as { configured: boolean; result: { status: string; pushed?: number } };
              if (!res.ok) throw new Error("Couldn't send.");
              if (!data.configured) return "Saved to the bell, because push isn't set up on the server.";
              return data.result.pushed ? `Sent to ${data.result.pushed} device${data.result.pushed > 1 ? "s" : ""}.` : "Saved to the bell. No devices are subscribed yet.";
            })
          }
        >
          Send a test
        </Button>
      </div>

      {msg && (
        <p role="status" className={msg.tone === "ok" ? "text-small text-ok" : "text-small text-danger"}>
          {msg.text}
        </p>
      )}
    </div>
  );
}
