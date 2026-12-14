"use client";
import { useEffect, useState } from "react";
import { BudgetSettings } from "@/components/shop/budget-settings";
import { AiSettings } from "@/components/me/ai-settings";
import { PushSettings } from "@/components/notify/push-settings";
import type { CategoryGroup, Settings } from "@/lib/db/schema";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { cn } from "@/components/ui/cn";
import { addPasskey, passkeyErrorMessage, patchProfile, searchCity, signOut } from "./api";
import { SaveIndicator, useAutosave } from "./use-autosave";
import { Switch, Unit, inputClass } from "./field";
import { Block } from "./block";
import { ThemeSetting } from "./theme-setting";
import { IndianWearSetting } from "./indian-wear-setting";
import { useIndianWear } from "@/lib/wardrobe/use-indian-wear";
import { indianWearState } from "@/lib/wardrobe/indian-wear";
import type { PasskeyInfo } from "./types";

/** UI rest-period groups → the category groups they set. */
export const REST_GROUPS: { id: string; label: string; groups: CategoryGroup[]; def: number }[] = [
  { id: "tops", label: "Tops", groups: ["top", "ethnic_top"], def: 4 },
  { id: "bottoms", label: "Bottoms", groups: ["bottom", "ethnic_bottom"], def: 2 },
  { id: "outerwear", label: "Outerwear", groups: ["outerwear"], def: 0 },
  { id: "shoes", label: "Shoes", groups: ["footwear"], def: 0 },
  { id: "accessories", label: "Accessories", groups: ["accessory", "jewellery", "watch", "bag"], def: 0 },
  { id: "festive", label: "Indian sets and drapes", groups: ["ethnic_set", "drape"], def: 30 },
];

function Row({ title, hint, children, className }: { title: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("grid gap-4 border-t border-line py-6 first:border-t-0 first:pt-0 lg:grid-cols-[minmax(0,14rem)_1fr] lg:gap-10", className)}>
      <div>
        <h3 className="text-subheading font-semibold text-ink">{title}</h3>
        {hint && <p className="mt-1 text-small text-ink-3">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const field = inputClass;

function CitySearch({ value, onChange }: { value: Settings["homeCity"]; onChange: (c: Settings["homeCity"] | null) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ name: string; lat: number; lon: number }[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(() => {
      searchCity(q)
        .then((r) => {
          setResults(r.results);
          setError(null);
        })
        .catch((e: Error) => setError(e.message));
    }, 300);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div>
      {value && (
        <div className="mb-3 flex items-center gap-2">
          <Chip static selected>
            {value.name}
          </Chip>
          <button type="button" className="inline-flex min-h-11 items-center px-2 text-small text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink" onClick={() => onChange(null)}>
            Clear
          </button>
        </div>
      )}
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search for a city" aria-label="Search home city" className={field} />
      {q.trim().length >= 2 && results.length > 0 && (
        <ul className="mt-2 divide-y divide-line overflow-hidden rounded-control border border-line-strong bg-surface shadow-2">
          {results.map((r) => (
            <li key={`${r.lat},${r.lon}`}>
              <button
                type="button"
                className="flex min-h-11 w-full items-center px-3.5 text-left text-small text-ink hover:bg-surface-2"
                onClick={() => {
                  onChange(r);
                  setQ("");
                  setResults([]);
                }}
              >
                {r.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-2 text-small text-danger">{error}</p>}
      <p className="mt-2 text-[13px] text-ink-3">Used for weather when your phone&rsquo;s location isn&rsquo;t available.</p>
    </div>
  );
}

function PasskeyManager({ initial, hasPassword }: { initial: PasskeyInfo[]; hasPassword: boolean }) {
  const [keys, setKeys] = useState(initial);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    const r = await fetch("/api/auth/passkeys");
    if (r.ok) setKeys(((await r.json()) as { passkeys: PasskeyInfo[] }).passkeys);
  };
  return (
    <div>
      {keys.length === 0 ? (
        <p className="text-small text-ink-2">No passkeys yet.{hasPassword ? " You sign in with your password." : ""}</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {keys.map((k, i) => (
            <li key={k.id} className="flex items-center justify-between gap-3 py-1 text-small">
              <span className="text-ink">
                <span className="mono">Passkey {String(i + 1).padStart(2, "0")}</span>
                <span className="ml-2 text-[13px] text-ink-3">
                  Added {new Date(k.createdAt).toLocaleDateString("en-GB")}
                  {k.transports?.includes("internal") ? ", this device" : ""}
                </span>
              </span>
              <button
                type="button"
                className="inline-flex min-h-11 items-center rounded-control px-3 text-small text-danger hover:bg-surface-2"
                onClick={async () => {
                  if (!confirm("Remove this passkey?")) return;
                  const r = await fetch(`/api/auth/passkeys/${encodeURIComponent(k.id)}`, { method: "DELETE" });
                  const d = (await r.json()) as { error?: string };
                  if (!r.ok) setMsg(d.error ?? "Couldn't remove");
                  else void refresh();
                }}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <Button
        variant="secondary"
        size="sm"
        className="mt-3"
        loading={busy}
        onClick={async () => {
          setBusy(true);
          setMsg(null);
          try {
            await addPasskey();
            await refresh();
            setMsg("Passkey added.");
          } catch (e) {
            setMsg(passkeyErrorMessage(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        Add a passkey
      </Button>
      {msg && <p className="mt-2 text-small text-ink-2">{msg}</p>}
    </div>
  );
}

export function SettingsPanel({ initial, passkeys, hasPassword }: { initial: Settings; passkeys: PasskeyInfo[]; hasPassword: boolean }) {
  const [s, setS] = useState<Settings>(initial);
  const state = useAutosave(s, (v) =>
    patchProfile({
      settings: {
        homeCity: v.homeCity ?? null,
        autoCleanAfterDays: v.autoCleanAfterDays ?? null,
        lowPowerMode: !!v.lowPowerMode,
        includeIndianWear: !!v.includeIndianWear,
        cooldownOverrides: v.cooldownOverrides ?? {},
      },
    }),
  );
  const set = (patch: Partial<Settings>) => setS((prev) => ({ ...prev, ...patch }));
  const indian = indianWearState(s.includeIndianWear, useIndianWear().ethnicOwned);
  const rest = (g: (typeof REST_GROUPS)[number]) => s.cooldownOverrides?.[g.groups[0]] ?? g.def;

  return (
    <Block id="settings-h" title="Settings" lead="Saved as you change them." aside={<SaveIndicator state={state} />}>

      <Row title="Theme" hint="Light or dark, or follow your device. Saved on this device.">
        <ThemeSetting />
      </Row>

      <Row title="Home city" hint="Weather and look suggestions fall back to this city.">
        <CitySearch value={s.homeCity} onChange={(homeCity) => set({ homeCity: homeCity ?? undefined })} />
      </Row>

      {/* Budgets, budget mode, home currency and deal threshold are owned by <BudgetSettings> (saves via /api/shop/settings). */}
      <Row title="Money" hint="Monthly budgets per currency, and when a price drop counts as a deal.">
        <BudgetSettings />
      </Row>

      <Row title="AI" hint="Use an Anthropic key, a Gemini key, or both. Choose which one styles your looks and which one renders try-ons.">
        <AiSettings />
      </Row>

      <Row title="Notifications" hint="Your morning look and deal alerts, sent to this device.">
        <PushSettings />
      </Row>

      <Row title="Rest periods" hint="Days a piece rests after you wear it before it's suggested again. Individual items can override.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {REST_GROUPS.filter((g) => g.id !== "festive" || indian.on || s.cooldownOverrides?.ethnic_set != null).map((g) => (
            <label key={g.id} className="block">
              <span className="mb-1.5 flex justify-between text-small text-ink-2">
                {g.label}
                {rest(g) !== g.def && <span className="hud text-ink">Changed</span>}
              </span>
              <div className="relative">
                <input
                  type="number"
                  min={0}
                  max={365}
                  inputMode="numeric"
                  value={rest(g)}
                  onChange={(e) => {
                    const n = Math.max(0, Math.min(365, Math.round(Number(e.target.value) || 0)));
                    const o = { ...s.cooldownOverrides };
                    for (const cg of g.groups) {
                      if (n === g.def) delete o[cg];
                      else o[cg] = n;
                    }
                    set({ cooldownOverrides: o });
                  }}
                  className={cn(field, "mono pr-12")}
                />
                <Unit>days</Unit>
              </div>
            </label>
          ))}
        </div>
      </Row>

      <Row title="Auto-clean" hint="Worn pieces are marked clean after a set number of days. When off, you mark them clean yourself.">
        <div className="flex flex-wrap items-center gap-4">
          <Switch label="Auto-clean" on={s.autoCleanAfterDays != null} onChange={(on) => set({ autoCleanAfterDays: on ? 3 : null })} />
          {s.autoCleanAfterDays != null && (
            <label className="flex items-center gap-2 text-small text-ink-2">
              after
              <input
                type="number"
                min={1}
                max={60}
                value={s.autoCleanAfterDays}
                onChange={(e) => set({ autoCleanAfterDays: Math.max(1, Math.min(60, Math.round(Number(e.target.value) || 1))) })}
                className={cn(field, "mono w-20")}
              />
              days
            </label>
          )}
        </div>
      </Row>

      <Row title="Indian wear" hint="Western pieces lead by default.">
        <IndianWearSetting state={indian} onChange={(includeIndianWear) => set({ includeIndianWear })} />
      </Row>

      <Row title="Low-power mode" hint="Less motion and a lighter 3D stage, to save battery on your phone.">
        <Switch label="Low-power mode" on={!!s.lowPowerMode} onChange={(lowPowerMode) => set({ lowPowerMode })} />
      </Row>

      <Row title="Passkeys" hint="Sign in with Face ID or Touch ID instead of a password.">
        <PasskeyManager initial={passkeys} hasPassword={hasPassword} />
      </Row>

      <Row title="Session">
        <Button variant="secondary" onClick={() => void signOut()}>
          Sign out
        </Button>
      </Row>
    </Block>
  );
}
