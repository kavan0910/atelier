"use client";
import { useEffect, useState } from "react";
import { Chip } from "@/components/ui/chip";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/components/ui/cn";
import { ChevronIcon } from "@/components/room/icons";
import { Switch } from "./field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type {
  AiSettingsDTO,
  PortraitQualityOption,
} from "@/lib/ai/settings-dto";
import type { UsageSummary } from "@/lib/ai/usage-summary";

type Pref = AiSettingsDTO["preference"];

/** "$1.20", "$0.07", "under $0.01". Estimates, in US dollars like the providers bill. */
export function usd(v: number): string {
  if (v <= 0) return "$0";
  if (v < 0.01) return "under $0.01";
  return `$${v < 10 ? v.toFixed(2) : v.toFixed(0)}`;
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

const QUALITY_TEXT: Record<
  PortraitQualityOption["id"],
  { label: string; what: string }
> = {
  economy: {
    label: "Economy",
    what: "The front renders when a look opens. Other angles render when you turn to them, the right side is the left side mirrored, and a frame turns sharper when you zoom in.",
  },
  best: {
    label: "Best",
    what: "Every angle is rendered on its own at high resolution, and the two angles beside the front render ahead of time.",
  },
};

function QualityPicker({
  value,
  options,
  disabled,
  onChange,
}: {
  value: Pref["portraitQuality"];
  options: PortraitQualityOption[];
  disabled?: boolean;
  onChange: (v: Pref["portraitQuality"]) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Avatar quality"
      className="grid gap-2 sm:grid-cols-2"
    >
      {options.map((o) => {
        const on = value === o.id;
        const t = QUALITY_TEXT[o.id];
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(o.id)}
            data-quality={o.id}
            className={cn(
              "flex min-h-11 flex-col items-start gap-1.5 rounded-panel border p-4 text-left",
              "transition-[border-color,box-shadow,transform] duration-[var(--dur-quick)] ease-[var(--ease)] active:scale-[0.99]",
              "disabled:opacity-60",
              on
                ? "border-ink shadow-[inset_0_0_0_1px_var(--ink)]"
                : "border-line-strong hover:border-control",
            )}
          >
            <span className="flex items-center gap-2 font-medium text-ink">
              <span
                aria-hidden
                className={cn(
                  "grid size-3.5 place-items-center rounded-pin border-[1.5px]",
                  on ? "border-ink bg-ink" : "border-control",
                )}
              />
              {t.label}
            </span>
            <span className="mono text-[13px] text-ink-2">
              About {plural(o.perLook.look, "render")} per look (
              {usd(o.costUsd.look)}), {o.perLook.fullTurn} for a full turn (
              {usd(o.costUsd.fullTurn)}).
            </span>
            <span className="text-small text-ink-3">{t.what}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The AI usage meter: this month's estimated cost as a big mono figure, the counts, then what the money went on. */
export function UsageMeter({ usage }: { usage: UsageSummary }) {
  const month = new Date(usage.since).toLocaleDateString("en-CA", {
    month: "long",
  });
  const none = usage.images === 0 && usage.textCalls === 0;
  return (
    <div data-testid="ai-usage">
      <h3 className="font-semibold text-ink">AI use this month</h3>
      <div className="mt-3 flex flex-wrap items-end gap-x-8 gap-y-3 border-t border-line pt-4">
        <p className="mono text-[2.5rem] leading-none text-ink">
          {usd(usage.costUsd)}
        </p>
        <dl className="flex gap-6">
          <div>
            <dt className="hud">Images</dt>
            <dd className="mono m-0 text-[18px] text-ink">{usage.images}</dd>
          </div>
          <div>
            <dt className="hud">Text calls</dt>
            <dd className="mono m-0 text-[18px] text-ink">{usage.textCalls}</dd>
          </div>
        </dl>
      </div>
      <p className="mt-3 text-ink-2">
        {none
          ? `No AI calls in ${month} yet.`
          : `This month: ${plural(usage.images, "image")}, ${plural(usage.textCalls, "text call")}, about ${usd(usage.costUsd)}.`}
      </p>
      {!none && (
        <ul className="mt-3 divide-y divide-line border-y border-line text-small">
          {usage.lines.map((l) => (
            <li
              key={l.key}
              className="flex items-baseline justify-between gap-4 py-2.5"
            >
              <span className="min-w-0 text-ink-2">{l.label}</span>
              <span className="mono shrink-0 text-[13px] text-ink">
                {l.calls} calls, {usd(l.costUsd)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-small text-ink-3">
        Estimates in US dollars from list prices, counted from {month} 1.
        {usage.failed > 0 &&
          ` ${plural(usage.failed, "call")} failed and cost nothing.`}{" "}
        Your Google or Anthropic bill has the real numbers. Saved renders and
        repeated answers are reused for free and aren&apos;t counted.
      </p>
    </div>
  );
}

const PROVIDER_LABEL = {
  anthropic: "Claude",
  gemini: "Gemini",
  fashn: "FASHN",
} as const;

const TEXT_OPTIONS: {
  id: Pref["aiProvider"];
  label: string;
  needs?: "anthropic" | "gemini";
}[] = [
  { id: "auto", label: "Auto" },
  { id: "anthropic", label: "Claude", needs: "anthropic" },
  { id: "gemini", label: "Gemini", needs: "gemini" },
];
const TRYON_OPTIONS: {
  id: Pref["tryOnProvider"];
  label: string;
  needs?: "gemini" | "fashn";
}[] = [
  { id: "auto", label: "Auto" },
  { id: "gemini", label: "Gemini", needs: "gemini" },
  { id: "fashn", label: "FASHN", needs: "fashn" },
];

async function request(init?: RequestInit): Promise<AiSettingsDTO> {
  const res = await fetch("/api/ai", init);
  const data = (await res.json().catch(() => ({}))) as AiSettingsDTO & {
    error?: string;
  };
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}

type KeyProvider = keyof AiSettingsDTO["keys"]["saved"];
const OWN_KEYS: {
  id: KeyProvider;
  name: string;
  where: string;
  detail: string;
}[] = [
  {
    id: "gemini",
    name: "Google Gemini",
    where: "aistudio.google.com/apikey",
    detail: "styling, tagging, try-on and the portrait",
  },
  {
    id: "anthropic",
    name: "Anthropic (Claude)",
    where: "console.anthropic.com",
    detail: "styling and tagging",
  },
  {
    id: "fashn",
    name: "FASHN",
    where: "app.fashn.ai",
    detail: "optional try-on service",
  },
];

async function keyRequest(
  method: "PUT" | "DELETE",
  body: { provider: KeyProvider; key?: string },
): Promise<void> {
  const res = await fetch("/api/ai/keys", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
}

/** One of the person's own keys: shows the saved hint, lets them paste a new one or remove it. Never shows a key. */
function OwnKeyRow({
  k,
  hint,
  onChanged,
}: {
  k: (typeof OWN_KEYS)[number];
  hint: string | null;
  onChanged: () => Promise<void>;
}) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = `own-key-${k.id}`;

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setValue("");
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the key");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="grid gap-2 py-3" data-own-key={k.id}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <label htmlFor={inputId} className="font-medium text-ink">
            {k.name}
          </label>
          <p className="mt-0.5 text-[13px] leading-snug text-ink-3">
            {k.detail}. Get one at{" "}
            <span className="mono text-ink-2">{k.where}</span>
          </p>
        </div>
        <span
          className={cn(
            "hud inline-flex shrink-0 items-center gap-1.5 rounded-pin border px-2 py-1",
            hint ? "border-ok/50 !text-ok" : "border-line-strong",
          )}
        >
          <span
            aria-hidden
            className={cn("size-1.5", hint ? "bg-ok" : "border border-ink-3")}
          />
          {hint ? `Saved ${hint}` : "Not added"}
        </span>
      </div>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim())
            void run(() => keyRequest("PUT", { provider: k.id, key: value }));
        }}
      >
        <Input
          id={inputId}
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={
            hint ? "Paste a new key to replace it" : "Paste your key"
          }
          value={value}
          onChange={(e) => setValue(e.target.value)}
          disabled={busy}
          className="min-w-0 flex-1"
        />
        <Button type="submit" size="md" disabled={busy || !value.trim()}>
          {hint ? "Replace" : "Save"}
        </Button>
        {hint && (
          <Button
            type="button"
            size="md"
            variant="ghost"
            disabled={busy}
            onClick={() =>
              void run(() => keyRequest("DELETE", { provider: k.id }))
            }
          >
            Remove
          </Button>
        )}
      </form>
      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
    </li>
  );
}

function KeyRow({
  name,
  env,
  on,
  detail,
}: {
  name: string;
  env: string;
  on: boolean;
  detail: string;
}) {
  return (
    <li className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="font-medium text-ink">{name}</p>
        <p className="mt-0.5 text-[13px] leading-snug text-ink-3">
          <code className="mono text-ink-2">{env}</code>, {detail}
        </p>
      </div>
      <span
        className={cn(
          "hud inline-flex shrink-0 items-center gap-1.5 rounded-pin border px-2 py-1",
          on ? "border-ok/50 !text-ok" : "border-line-strong",
        )}
      >
        <span
          aria-hidden
          className={cn("size-1.5", on ? "bg-ok" : "border border-ink-3")}
        />
        {on ? "Configured" : "Not set"}
      </span>
    </li>
  );
}

function Picker<T extends string>({
  label,
  value,
  options,
  configured,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: {
    id: T;
    label: string;
    needs?: keyof AiSettingsDTO["status"]["configured"];
  }[];
  configured: AiSettingsDTO["status"]["configured"];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const missing = o.needs ? !configured[o.needs] : false;
        return (
          <Chip
            key={o.id}
            selected={value === o.id}
            disabled={disabled || missing}
            title={
              missing
                ? `Add the ${PROVIDER_LABEL[o.needs!]} key to use this`
                : undefined
            }
            className={cn(missing && "cursor-not-allowed opacity-45")}
            onClick={() => onChange(o.id)}
          >
            {o.label}
          </Chip>
        );
      })}
    </div>
  );
}

/**
 * AI provider settings for the Me screen: which keys are configured (never the keys themselves),
 * styling provider (Auto / Claude / Gemini) and try-on provider (Auto / Gemini / FASHN).
 */
export function AiSettings({ className }: { className?: string }) {
  const [data, setData] = useState<AiSettingsDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    request()
      .then((d) => live && setData(d))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, []);

  async function save(patch: Partial<Pref>) {
    if (!data) return;
    const previous = data;
    setData({ ...data, preference: { ...data.preference, ...patch } });
    setSaving(true);
    setError(null);
    try {
      setData(
        await request({
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(patch),
        }),
      );
    } catch (e) {
      setData(previous);
      setError(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  }

  if (!data) {
    return (
      <section className={cn("py-5", className)} aria-label="AI providers">
        {error ? (
          <p className="text-small text-ink-3">
            AI settings couldn&apos;t load: {error}
          </p>
        ) : (
          <Spinner label="Loading AI settings" />
        )}
      </section>
    );
  }

  const { status, preference, models, portrait, usage, keys } = data;
  const c = status.configured;
  const none = !c.anthropic && !c.gemini;
  const refresh = async () => setData(await request());

  return (
    <section className={cn("grid gap-6", className)} aria-label="AI providers">
      <div>
        <h3 className="font-semibold text-ink">Your own API keys</h3>
        <p className="mt-1 text-small text-ink-3">
          {keys.publicSite
            ? "On this site, AI features run only on a key you add yourself. A Gemini key or an Anthropic key is enough on its own."
            : keys.serverKeys
              ? "Optional: a key you add here is used instead of Atelier's server key for that provider."
              : "AI features run on a key you add yourself. A Gemini key or an Anthropic key is enough on its own."}{" "}
          Keys are encrypted, used only for your account, and never shown again
          after you save them.
        </p>
        <ul className="mt-2 divide-y divide-line">
          {OWN_KEYS.map((k) => (
            <OwnKeyRow
              key={k.id}
              k={k}
              hint={keys.saved[k.id]}
              onChanged={refresh}
            />
          ))}
        </ul>
      </div>

      {keys.serverKeys && (
        <div>
          <h3 className="font-semibold text-ink">Atelier&apos;s server keys</h3>
          <p className="mt-1 text-small text-ink-3">
            Read from .env.local and used only for your account, on the private
            site. Never shown here, and never used on the public site.
          </p>
          <ul className="mt-2 divide-y divide-line">
            <KeyRow
              name="Anthropic (Claude)"
              env="ANTHROPIC_API_KEY"
              on={c.anthropic}
              detail={`styling and tagging, ${models.anthropic.reasoning}, ${models.anthropic.fast}`}
            />
            <KeyRow
              name="Google Gemini"
              env="GEMINI_API_KEY"
              on={c.gemini}
              detail={`styling, tagging and try-on, ${models.gemini.reasoning}, ${models.gemini.fast}, ${models.gemini.image}`}
            />
            <KeyRow
              name="FASHN"
              env="FASHN_API_KEY"
              on={c.fashn}
              detail="optional try-on service (tops, bottoms, one-pieces)"
            />
          </ul>
        </div>
      )}

      <div>
        <h3 className="font-semibold text-ink">Styling and tagging</h3>
        <p className="mt-1 mb-3 text-small text-ink-3">
          {status.text
            ? `Using ${PROVIDER_LABEL[status.text]} now.`
            : "Off. Looks use the built-in rules and tags are filled in by hand."}
          {preference.aiProvider === "auto" &&
            c.anthropic &&
            c.gemini &&
            " Auto uses Claude when both keys are set."}
        </p>
        <Picker
          label="Styling provider"
          value={preference.aiProvider}
          options={TEXT_OPTIONS}
          configured={c}
          disabled={saving}
          onChange={(v) => save({ aiProvider: v })}
        />
      </div>

      <div>
        <h3 className="font-semibold text-ink">Try-on</h3>
        <p className="mt-1 mb-3 text-small text-ink-3">
          {status.image
            ? `Using ${PROVIDER_LABEL[status.image]} now.`
            : c.anthropic
              ? "Off. Try-on needs a Gemini or FASHN key, because Claude can't generate images."
              : "Off. Try-on needs a Gemini or FASHN key."}
        </p>
        <Picker
          label="Try-on provider"
          value={preference.tryOnProvider}
          options={TRYON_OPTIONS}
          configured={c}
          disabled={saving}
          onChange={(v) => save({ tryOnProvider: v })}
        />
      </div>

      <div>
        <h3 className="font-semibold text-ink">Avatar quality</h3>
        <p className="mt-1 mb-3 text-small text-ink-3">
          How the turning portrait is rendered. Renders you already have are
          kept either way.
          {!c.gemini && " Needs a Gemini key."}
        </p>
        <QualityPicker
          value={preference.portraitQuality}
          options={portrait.options}
          disabled={saving}
          onChange={(v) => save({ portraitQuality: v })}
        />
        <div className="mt-4 flex items-start justify-between gap-6 border-t border-line pt-4">
          <div>
            <p className="font-medium text-ink">
              Make new portraits and try-ons
            </p>
            <p className="mt-1 text-small text-ink-3">
              {preference.portraitRenders
                ? "On. New portraits and “See it on me” try-ons are rendered with the image model, which costs money (see above)."
                : "Off. Portraits and try-ons you already have still show, but nothing new is rendered and “See it on me” is turned off, so it costs nothing."}
            </p>
          </div>
          <Switch
            on={preference.portraitRenders}
            onChange={(v) => save({ portraitRenders: v })}
            label="Make new portraits and try-ons"
            disabled={saving}
          />
        </div>
      </div>

      <UsageMeter usage={usage} />

      {keys.serverKeys && (
        <details
          className="group/how border-y border-line text-small text-ink-2"
          open={none}
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 font-medium text-ink [&::-webkit-details-marker]:hidden">
            How to add a key
            <ChevronIcon
              dir="down"
              size={16}
              className="text-ink-3 transition-transform duration-150 group-open/how:rotate-180"
            />
          </summary>
          <ol className="list-decimal space-y-1.5 pb-1 pl-5 marker:font-mono marker:text-ink-3">
            <li>
              Create <code className="mono text-ink">.env.local</code> in the
              project folder (next to{" "}
              <code className="mono text-ink">package.json</code>).
            </li>
            <li>
              Add one or more lines, for example{" "}
              <code className="mono text-ink">GEMINI_API_KEY=…</code> or{" "}
              <code className="mono text-ink">ANTHROPIC_API_KEY=…</code>{" "}
              (optional: <code className="mono text-ink">FASHN_API_KEY=…</code>
              ).
            </li>
            <li>
              Restart the app. Keys stay on your Mac and are never shown here.
            </li>
          </ol>
          <p className="mt-2 pb-3 text-ink-3">
            One key is enough. With both, pick which one styles your looks
            above.
          </p>
        </details>
      )}

      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
