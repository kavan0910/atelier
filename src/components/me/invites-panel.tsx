"use client";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Block } from "./block";
import { inputClass } from "./field";

type Invite = { id: string; hint: string; createdAt: number; expiresAt: number; status: "active" | "claimed" | "used" | "expired" | "revoked"; usedBy: string | null; usedAt: number | null };
type Member = { id: string; displayName: string; email: string; createdAt: number; expiresAt: number | null };
type TempLogin = { username: string; password: string; expiresAt: number };
const HOURS = [1, 24, 72] as const;
const untilText = (ms: number) => (ms <= 0 ? "expired" : ms < 3_600_000 ? `${Math.ceil(ms / 60_000)} min` : `${Math.round(ms / 3_600_000)} h`);
type Fresh = { id: string; code: string; expiresAt: number };

const MINUTES = [5, 10, 15, 30] as const;

const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

function useNow(on: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { ...init, headers: { "content-type": "application/json", ...init?.headers } });
  const data = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(data.error ?? "Something went wrong");
  return data;
}

/**
 * Owner only: invite friends. Make a one-time code that works for a few minutes, read it out or send the link, and see
 * who has joined. Codes are shown once (only a hash is stored); an unused code can be revoked.
 */
export function InvitesPanel() {
  const [minutes, setMinutes] = useState<(typeof MINUTES)[number]>(10);
  const [fresh, setFresh] = useState<Fresh | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [hours, setHours] = useState<(typeof HOURS)[number]>(24);
  const [tempName, setTempName] = useState("");
  const [temp, setTemp] = useState<TempLogin | null>(null);
  const [tempBusy, setTempBusy] = useState(false);
  const [tempCopied, setTempCopied] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const live = invites.some((i) => i.status === "active" || i.status === "claimed") || !!fresh;
  const now = useNow(live || !!temp || members.some((m) => m.expiresAt != null));

  const load = useCallback(
    () =>
      call<{ invites: Invite[]; members: Member[] }>("/api/invites").then(
        (d) => {
          setInvites(d.invites);
          setMembers(d.members);
        },
        (e) => setError(e instanceof Error ? e.message : "Couldn't load invites."),
      ),
    [],
  );
  // Load now, and refresh every 15 s while a code is live (it runs out, or a friend joins).
  useEffect(() => {
    let t: ReturnType<typeof setInterval> | undefined;
    const first = setTimeout(() => void load(), 0);
    if (live) t = setInterval(() => void load(), 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [live, load]);

  const generate = async () => {
    setBusy(true);
    setError(null);
    setCopied(null);
    try {
      const d = await call<Fresh & { invites: Invite[] }>("/api/invites", { method: "POST", body: JSON.stringify({ minutes }) });
      setFresh({ id: d.id, code: d.code, expiresAt: d.expiresAt });
      setInvites(d.invites);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't make a code.");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    try {
      const d = await call<{ invites: Invite[] }>(`/api/invites/${id}`, { method: "DELETE" });
      setInvites(d.invites); // the code card stays and shows "Revoked."
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't revoke that code.");
    }
  };

  const makeTemp = async () => {
    setTempBusy(true);
    setError(null);
    setTempCopied(false);
    try {
      const d = await call<TempLogin & { members: Member[] }>("/api/members", { method: "POST", body: JSON.stringify({ hours, name: tempName.trim() || undefined }) });
      setTemp({ username: d.username, password: d.password, expiresAt: d.expiresAt });
      setMembers(d.members);
      setTempName("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't make a login.");
    } finally {
      setTempBusy(false);
    }
  };
  const copyTemp = async () => {
    if (!temp) return;
    const until = new Date(temp.expiresAt).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
    try {
      await navigator.clipboard.writeText(`Atelier: ${window.location.origin}/login\nEmail: ${temp.username}\nPassword: ${temp.password}\nWorks until ${until}.`);
      setTempCopied(true);
    } catch {
      setError("Couldn't copy. Select the details and copy them yourself.");
    }
  };

  const remove = async (id: string) => {
    setRemoving(id);
    setError(null);
    try {
      const d = await call<{ members: Member[] }>(`/api/members/${id}`, { method: "DELETE" });
      setMembers(d.members);
      setConfirming(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't remove that account.");
    } finally {
      setRemoving(null);
    }
  };

  const link = fresh ? `${window.location.origin}/login?code=${fresh.code}` : "";
  const copy = async (what: "code" | "link") => {
    try {
      await navigator.clipboard.writeText(what === "code" ? fresh!.code : link);
      setCopied(what);
    } catch {
      setError("Couldn't copy. Select the code and copy it yourself.");
    }
  };

  const freshLeft = fresh ? fresh.expiresAt - now : 0;
  const freshRow = fresh ? invites.find((i) => i.id === fresh.id) : undefined;
  const freshState = !fresh ? null : freshRow?.status === "used" ? "used" : freshRow?.status === "revoked" ? "revoked" : freshRow?.status === "claimed" ? "claimed" : freshLeft <= 0 ? "expired" : "active";
  const others = invites.filter((i) => i.id !== fresh?.id).slice(0, 8);

  return (
    <div className="flex flex-col gap-12">
      <Block id="invite-h" title="Invite a friend" lead="Atelier is invite-only. Make a one-time code, give it to a friend, and they can create their own account with it before it runs out. Each code makes one account.">
        <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Code works for">
          <span className="mr-1 text-small text-ink-2">Works for</span>
          {MINUTES.map((m) => (
            <Chip key={m} role="radio" aria-checked={minutes === m} selected={minutes === m} onClick={() => setMinutes(m)}>
              {m} min
            </Chip>
          ))}
        </div>
        <Button className="mt-5" size="lg" loading={busy} onClick={generate}>
          {fresh ? "Make another code" : "Make an invite code"}
        </Button>

        {fresh && (
          <div className="mt-6 rounded-panel border border-line bg-surface p-5" aria-live="polite">
            <p className="hud">Invite code</p>
            <p data-testid="invite-code" className={`mono mt-2 select-all text-[clamp(2rem,9vw,3rem)] leading-none tracking-[0.12em] ${freshState === "active" ? "text-ink" : "text-ink-3 line-through"}`}>
              {fresh.code}
            </p>
            <p className="mono mt-3 text-[13px] text-ink-2">
              {freshState === "active" && <>Works for {mmss(freshLeft)} more</>}
              {freshState === "claimed" && <>Entered. Your friend is creating their account.</>}
              {freshState === "used" && <>Used by {freshRow?.usedBy ?? "a friend"}.</>}
              {freshState === "expired" && <>Ran out. Make a new one.</>}
              {freshState === "revoked" && <>Revoked.</>}
            </p>
            {freshState === "active" && (
              <div className="mt-4 flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => copy("code")}>
                  {copied === "code" ? "Code copied" : "Copy code"}
                </Button>
                <Button variant="secondary" onClick={() => copy("link")}>
                  {copied === "link" ? "Link copied" : "Copy sign-up link"}
                </Button>
                <Button variant="ghost" onClick={() => revoke(fresh.id)}>
                  Revoke
                </Button>
              </div>
            )}
            <p className="mt-4 text-[13px] text-ink-3">The code is shown only here, once. The link opens the sign-up page with the code filled in.</p>
          </div>
        )}
        {error && (
          <p role="alert" className="mt-5 border-l-2 border-danger py-1 pl-3 text-small text-danger">
            {error}
          </p>
        )}

        {others.length > 0 && (
          <div className="mt-8">
            <h3 className="text-subheading font-semibold text-ink">Recent codes</h3>
            <ul className="mt-3 divide-y divide-line border-y border-line">
              {others.map((i) => {
                const left = i.expiresAt - now;
                const status = i.status === "active" && left <= 0 ? "expired" : i.status;
                return (
                  <li key={i.id} className="flex min-h-12 items-center justify-between gap-3 py-2 text-small">
                    <span className="mono text-ink-2">····-··{i.hint}</span>
                    <span className="mono flex-1 truncate text-right text-[13px] text-ink-3">
                      {status === "active" && `works for ${mmss(left)}`}
                      {status === "claimed" && "entered, account in progress"}
                      {status === "used" && `used by ${i.usedBy ?? "a friend"}`}
                      {status === "expired" && "ran out"}
                      {status === "revoked" && "revoked"}
                    </span>
                    {(status === "active" || status === "claimed") && (
                      <Button size="sm" variant="ghost" onClick={() => revoke(i.id)}>
                        Revoke
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </Block>

      <Block id="temp-h" title="Temporary login" lead="A ready-made email and password to share. It works straight away, with no sign-up, and expires by itself: after that it stops working and the account and everything in it are deleted.">
        <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Login works for">
          <span className="mr-1 text-small text-ink-2">Works for</span>
          {HOURS.map((h) => (
            <Chip key={h} role="radio" aria-checked={hours === h} selected={hours === h} onClick={() => setHours(h)}>
              {h === 1 ? "1 hour" : h === 24 ? "24 hours" : "3 days"}
            </Chip>
          ))}
        </div>
        <label className="mt-4 block max-w-sm">
          <span className="mb-1.5 block text-small text-ink-2">Who it&apos;s for (optional)</span>
          <input value={tempName} onChange={(e) => setTempName(e.target.value)} maxLength={80} placeholder="Guest" className={inputClass} />
        </label>
        <Button className="mt-5" size="lg" loading={tempBusy} onClick={makeTemp}>
          Make a temporary login
        </Button>
        {temp && (
          <div data-testid="temp-login" className="mt-6 rounded-panel border border-line bg-surface p-5" aria-live="polite">
            <dl className="grid gap-3">
              <div>
                <dt className="hud">Email</dt>
                <dd data-testid="temp-username" className="mono m-0 mt-1 select-all break-all text-[17px] text-ink">{temp.username}</dd>
              </div>
              <div>
                <dt className="hud">Password</dt>
                <dd data-testid="temp-password" className="mono m-0 mt-1 select-all text-[22px] tracking-[0.08em] text-ink">{temp.password}</dd>
              </div>
            </dl>
            <p className="mono mt-3 text-[13px] text-ink-2">Expires in {untilText(temp.expiresAt - now)}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="secondary" onClick={copyTemp}>
                {tempCopied ? "Copied" : "Copy login details"}
              </Button>
            </div>
            <p className="mt-4 text-[13px] text-ink-3">The password is shown only here, once. Remove the login below to end it early.</p>
          </div>
        )}
      </Block>

      <Block id="members-h" title="People" lead="Everyone with an account. Each person's wardrobe, photos and settings are their own. Removing someone deletes their account and all of it, and signs them out.">
        <ul className="divide-y divide-line border-y border-line">
          {members.map((m, i) => (
            <li key={m.id} className="flex min-h-14 items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="block truncate text-ink">
                  {m.displayName}
                  {i === 0 && <span className="hud ml-2">owner</span>}
                  {m.expiresAt != null && <span className="hud ml-2">temporary, {m.expiresAt - now > 0 ? `${untilText(m.expiresAt - now)} left` : "expired"}</span>}
                </span>
                <span className="mono block truncate text-[12px] text-ink-3">{m.email}</span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="mono hidden text-[12px] text-ink-3 sm:inline">joined {day(m.createdAt)}</span>
                {i > 0 &&
                  (confirming === m.id ? (
                    <>
                      <Button size="sm" variant="danger" loading={removing === m.id} onClick={() => remove(m.id)} aria-label={`Remove ${m.displayName} and all their data`}>
                        Remove for good
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>
                        Keep
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => setConfirming(m.id)} aria-label={`Remove ${m.displayName}`}>
                      Remove
                    </Button>
                  ))}
              </span>
            </li>
          ))}
        </ul>
      </Block>
    </div>
  );
}
