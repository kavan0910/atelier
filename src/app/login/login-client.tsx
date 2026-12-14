"use client";
import { useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { Button } from "@/components/ui/button";
import { addPasskey, passkeyErrorMessage, signInWithPasskey } from "@/components/me/api";
import { TextField } from "@/components/me/field";

const noop = () => () => {};
function useWebAuthn() {
  return useSyncExternalStore(noop, () => browserSupportsWebAuthn(), () => false);
}

class ApiError extends Error {
  constructor(message: string, readonly needsInvite = false) {
    super(message);
  }
}

async function post(url: string, body: unknown) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await r.json().catch(() => ({}))) as { error?: string; redirect?: string; needsInvite?: boolean };
  if (!r.ok) throw new ApiError(data.error ?? "Something went wrong", !!data.needsInvite);
  return data;
}

function PasskeyGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
      <circle cx="9" cy="8" r="4" />
      <path d="M2 21c0-4 3-7 7-7 1.5 0 2.8.4 3.9 1.1M17 11a3 3 0 1 0 0 6 3 3 0 0 0 0-6zm0 6v5m0-2h2" />
    </svg>
  );
}

/** A plain form block: a heading, one short line, the form. No card: the studio beside it is the cover. */
function Panel({ title, lead, children }: { title: string; lead?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <h1 className="display text-heading text-ink">{title}</h1>
      {lead && <p className="mt-2 text-small text-ink-2">{lead}</p>}
      {children}
    </div>
  );
}

function SwitchLink({ prompt, label, onClick }: { prompt: string; label: string; onClick: () => void }) {
  return (
    <p className="mt-6 border-t border-line pt-4 text-small text-ink-2">
      {prompt}{" "}
      <button
        type="button"
        className="inline-flex min-h-11 items-center px-1 text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink"
        onClick={onClick}
      >
        {label}
      </button>
    </p>
  );
}

type Mode = "signin" | "invite" | "signup" | "passkey-offer";

/**
 * Sign in, and sign up. After the owner's account exists, sign-up is invite-only: step one checks the one-time code
 * the owner gave you ("invite"), and only a valid code opens the account form ("signup").
 */
export function LoginClient({
  mode: initialMode,
  firstRun,
  signup,
  initialCode = "",
  next,
}: {
  mode: Mode;
  firstRun: boolean;
  /** How accounts are made right now (see signupMode on the server). */
  signup: "open" | "invite" | "closed";
  initialCode?: string;
  next: string;
}) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [after, setAfter] = useState("/onboarding");
  const webauthn = useWebAuthn();

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(key.startsWith("passkey") ? passkeyErrorMessage(e) : e instanceof Error ? e.message : "Something went wrong");
      setBusy(null);
    }
  };

  const onSignin = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void run("password", async () => {
      const r = await post("/api/auth/login", { email: f.get("email"), password: f.get("password"), next });
      window.location.assign(r.redirect ?? next);
    });
  };

  const onInvite = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void run("invite", async () => {
      await post("/api/auth/invite", { code: f.get("code") });
      setBusy(null);
      setMode("signup");
    });
  };

  const onSignup = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get("password") !== f.get("confirm")) return setError("Passwords don't match.");
    void run("signup", async () => {
      let r;
      try {
        r = await post("/api/auth/signup", { displayName: f.get("displayName"), email: f.get("email"), password: f.get("password") });
      } catch (err) {
        if (err instanceof ApiError && err.needsInvite) setMode("invite"); // the code ran out or was used meanwhile
        throw err;
      }
      setAfter(r.redirect ?? "/onboarding");
      setBusy(null);
      if (webauthn) setMode("passkey-offer");
      else window.location.assign(r.redirect ?? "/onboarding");
    });
  };

  const errorLine = error && (
    <p role="alert" className="mt-5 border-l-2 border-danger py-1 pl-3 text-small text-danger">
      {error}
    </p>
  );

  return (
    <div className="w-full">
      {mode === "signin" && (
        <>
          <Panel title="Sign in">
            {webauthn && (
              <>
                <Button
                  size="lg"
                  block
                  className="mt-6"
                  loading={busy === "passkey"}
                  onClick={() =>
                    run("passkey", async () => {
                      window.location.assign(await signInWithPasskey(next));
                    })
                  }
                  icon={<PasskeyGlyph />}
                >
                  Sign in with a passkey
                </Button>
                <div className="my-6 flex items-center gap-3" aria-hidden>
                  <span className="h-px flex-1 bg-line" />
                  <span className="hud">or</span>
                  <span className="h-px flex-1 bg-line" />
                </div>
              </>
            )}
            <form onSubmit={onSignin} className={webauthn ? "space-y-4" : "mt-6 space-y-4"}>
              <TextField label="Email" name="email" type="email" autoComplete="username webauthn" required />
              <TextField label="Password" name="password" type="password" autoComplete="current-password" required />
              <Button type="submit" variant={webauthn ? "secondary" : "primary"} size="lg" block loading={busy === "password"} className="!mt-6">
                Sign in with password
              </Button>
            </form>
            {errorLine}
          </Panel>
          {signup === "open" && <SwitchLink prompt="No account yet?" label="Create an account" onClick={() => setMode("signup")} />}
          {signup === "invite" && (
            <SwitchLink
              prompt="Got an invite code?"
              label="Create an account"
              onClick={() => {
                setError(null);
                setMode("invite");
              }}
            />
          )}
        </>
      )}

      {mode === "invite" && (
        <>
          <Panel title="Enter your invite code" lead="Atelier is invite-only. Enter the code you were given; it only works for a few minutes.">
            <form onSubmit={onInvite} className="mt-6 space-y-4">
              <TextField
                label="Invite code"
                name="code"
                defaultValue={initialCode}
                autoComplete="one-time-code"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="XXXX-XXXX"
                maxLength={20}
                required
                inputClassName="mono tracking-[0.2em] uppercase"
              />
              <Button type="submit" size="lg" block loading={busy === "invite"} className="!mt-6">
                Check code
              </Button>
            </form>
            {errorLine}
          </Panel>
          <SwitchLink
            prompt="Have an account?"
            label="Sign in"
            onClick={() => {
              setError(null);
              setMode("signin");
            }}
          />
        </>
      )}

      {mode === "signup" && (
        <>
          <Panel
            title="Create your account"
            lead={firstRun ? "You are the first person here, so this account owns Atelier." : signup === "invite" ? "Your invite code is valid. Finish within 15 minutes." : undefined}
          >
            <form onSubmit={onSignup} className="mt-6 space-y-4">
              <TextField label="Your name" name="displayName" autoComplete="name" required maxLength={80} />
              <TextField label="Email" name="email" type="email" autoComplete="email" required />
              <TextField
                label="Password"
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
                hint="At least 8 characters. You can add a passkey next."
              />
              <TextField label="Confirm password" name="confirm" type="password" autoComplete="new-password" minLength={8} required />
              <Button type="submit" size="lg" block loading={busy === "signup"} className="!mt-6">
                Create account
              </Button>
            </form>
            {errorLine}
          </Panel>
          {!firstRun && <SwitchLink prompt="Have an account?" label="Sign in" onClick={() => setMode("signin")} />}
        </>
      )}

      {mode === "passkey-offer" && (
        <Panel title="Add a passkey?" lead="Sign in with Face ID, Touch ID or your device PIN instead of typing a password. Your password still works.">
          <Button
            size="lg"
            block
            className="mt-6"
            icon={<PasskeyGlyph />}
            loading={busy === "passkey-add"}
            onClick={() =>
              run("passkey-add", async () => {
                await addPasskey();
                window.location.assign(after);
              })
            }
          >
            Add a passkey
          </Button>
          <Button variant="ghost" size="lg" block className="mt-2" onClick={() => window.location.assign(after)}>
            Not now
          </Button>
          {errorLine}
        </Panel>
      )}
    </div>
  );
}
