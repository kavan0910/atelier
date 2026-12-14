"use client";
/**
 * Budget and deal settings (SPEC §10). Self-contained: loads its own settings when `initial` is omitted and
 * autosaves to PATCH /api/shop/settings. Mount anywhere (Me → Settings, Shop sheet):
 *   <BudgetSettings />            or   <BudgetSettings initial={data.settings} onSaved={() => router.refresh()} />
 */
import { useEffect, useRef, useState } from "react";
import type { BudgetSettingsDTO } from "@/lib/money/dto";
import { currencySymbol, formatMoney } from "@/lib/money/currency";
import { Chip, Spinner, cn } from "@/components/ui";
import { getBudgetSettings, saveBudgetSettings } from "./api";

type Draft = { INR: string; CAD: string; budgetMode: BudgetSettingsDTO["budgetMode"]; homeCurrency: string; dealDropPercent: number; fMonthly: string; fBottle: string; fDesigner: string; fCaps: string };

const toDraft = (s: BudgetSettingsDTO): Draft => ({
  INR: s.budgets.INR != null ? String(s.budgets.INR) : "",
  CAD: s.budgets.CAD != null ? String(s.budgets.CAD) : "",
  budgetMode: s.budgetMode,
  homeCurrency: s.homeCurrency,
  dealDropPercent: s.dealDropPercent,
  fMonthly: s.fragrance?.monthly != null ? String(s.fragrance.monthly) : "",
  fBottle: s.fragrance?.perBottle != null ? String(s.fragrance.perBottle) : "",
  fDesigner: s.fragrance?.designer != null ? String(s.fragrance.designer) : "",
  fCaps: s.fragrance?.caps != null ? String(s.fragrance.caps) : "",
});

const num = (s: string): number | null => {
  const n = Number(s.replace(/[,\s]/g, ""));
  return s.trim() && Number.isFinite(n) && n >= 0 ? n : null;
};

const field =
  "h-12 w-full min-w-0 rounded-control border border-control bg-surface pl-12 pr-3 mono tabular-nums text-ink placeholder:text-ink-3 outline-none transition-colors duration-150 focus-visible:border-ink focus-visible:outline-none";

function Row({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-3 border-t border-line py-5 md:grid-cols-[minmax(0,13rem)_1fr] md:gap-8">
      <div>
        <h3 className="text-[15px] font-medium text-ink">{title}</h3>
        {hint && <p className="mt-1 text-[13px] leading-snug text-ink-3">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function BudgetSettings({ initial, onSaved, className }: { initial?: BudgetSettingsDTO; onSaved?: (s: BudgetSettingsDTO) => void; className?: string }) {
  const [draft, setDraft] = useState<Draft | null>(initial ? toDraft(initial) : null);
  const [fragrance, setFragrance] = useState<BudgetSettingsDTO["fragrance"] | null>(initial?.fragrance ?? null);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [addInr, setAddInr] = useState(false);
  const lastSaved = useRef<string | null>(initial ? JSON.stringify(toDraft(initial)) : null);
  const onSavedRef = useRef(onSaved);
  useEffect(() => {
    onSavedRef.current = onSaved;
  });

  useEffect(() => {
    if (initial) return;
    getBudgetSettings()
      .then(({ settings }) => {
        const d = toDraft(settings);
        lastSaved.current = JSON.stringify(d);
        setDraft(d);
        setFragrance(settings.fragrance ?? null);
      })
      .catch((e: Error) => setLoadError(e.message));
  }, [initial]);

  useEffect(() => {
    if (!draft) return;
    const snap = JSON.stringify(draft);
    if (snap === lastSaved.current) return;
    const t = setTimeout(async () => {
      setState("saving");
      try {
        const { settings } = await saveBudgetSettings({
          budgets: { INR: num(draft.INR), CAD: num(draft.CAD) },
          budgetMode: draft.budgetMode,
          homeCurrency: draft.homeCurrency,
          dealDropPercent: draft.dealDropPercent,
          fragrance: { monthly: num(draft.fMonthly), perBottle: num(draft.fBottle), designer: num(draft.fDesigner), caps: num(draft.fCaps) },
        });
        lastSaved.current = snap;
        setFragrance(settings.fragrance ?? null);
        setState("saved");
        onSavedRef.current?.(settings);
      } catch {
        setState("error");
      }
    }, 700);
    return () => clearTimeout(t);
  }, [draft]);

  if (loadError) return <p className="text-[14px] text-danger">{loadError}</p>;
  if (!draft) return <Spinner size={20} label="Loading budget settings" />;
  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  // INR stays available: shown once it has a budget, is the home currency, or the owner asks for it.
  const showInr = addInr || draft.INR.trim() !== "" || draft.homeCurrency === "INR";

  return (
    <div className={cn("text-ink", className)}>
      <div className="mb-1 flex items-center justify-between">
        <p className="plaque-text">Budgets and deals</p>
        <span aria-live="polite" className={cn("text-small text-ink-2 transition-opacity", state === "idle" ? "opacity-0" : "opacity-100", state === "error" && "text-danger")}>
          {{ idle: "", saving: "Saving", saved: "Saved", error: "Couldn't save" }[state]}
        </span>
      </div>

      <Row title="Budget mode" hint="Separate keeps one budget per currency. Converted adds everything into one budget in your home currency.">
        <div className="flex flex-wrap gap-2">
          <Chip selected={draft.budgetMode === "separate"} onClick={() => set({ budgetMode: "separate" })}>Separate per currency</Chip>
          <Chip selected={draft.budgetMode === "converted"} onClick={() => set({ budgetMode: "converted" })}>One converted budget</Chip>
        </div>
        {draft.budgetMode === "converted" && (
          <div className="mt-4">
            <p className="mb-2 text-[13px] text-ink-3">Home currency</p>
            <div className="flex gap-2">
              {(["CAD", "INR"] as const).map((c) => (
                <Chip key={c} selected={draft.homeCurrency === c} onClick={() => set({ homeCurrency: c })}>{c}</Chip>
              ))}
            </div>
          </div>
        )}
      </Row>

      <Row
        title="Monthly budgets"
        hint={draft.budgetMode === "converted" ? `Set the ${draft.homeCurrency} budget. Purchases in other currencies are converted and added to it.` : "Each purchase counts against the currency it was paid in. Leave blank for no limit."}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {(["CAD", "INR"] as const).filter((c) => c === "CAD" || showInr).map((c) => (
            <label key={c} className="relative block">
              <span className="sr-only">{c} monthly budget</span>
              <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[13px] text-ink-3">
                {currencySymbol(c)}
              </span>
              <input inputMode="decimal" value={draft[c]} onChange={(e) => set({ [c]: e.target.value } as Partial<Draft>)} placeholder={`${c}, no limit`} className={field} />
            </label>
          ))}
        </div>
        {!showInr && (
          <button
            type="button"
            onClick={() => setAddInr(true)}
            className="mt-2 inline-flex min-h-11 items-center text-small text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink"
          >
            Add an INR budget
          </button>
        )}
      </Row>

      {fragrance && (
        <Row
          title="Fragrance & caps"
          hint="Perfume and cap picks in Shop, and perfume suggestions, stay within these. Designer bottles (Dior, Chanel, YSL…) have their own limit. Leave a field blank for the usual limit."
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                ["fMonthly", "Perfume per month", "No monthly limit"],
                ["fBottle", "Most per bottle", `Usually ${formatMoney(fragrance.defaults.perBottle, fragrance.currency)}`],
                ["fDesigner", "Most per designer bottle", `Usually ${formatMoney(fragrance.defaults.designer, fragrance.currency)}`],
                ["fCaps", "Most per cap", `Usually ${formatMoney(fragrance.defaults.caps, fragrance.currency)}`],
              ] as const
            ).map(([k, label, ph]) => (
              <label key={k} className="block">
                <span className="mb-1.5 block text-[13px] text-ink-2">{label}</span>
                <span className="relative block">
                  <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[13px] text-ink-3">
                    {currencySymbol(fragrance.currency)}
                  </span>
                  <input inputMode="decimal" value={draft[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<Draft>)} placeholder={ph} aria-label={`${label} (${fragrance.currency})`} className={field} />
                </span>
              </label>
            ))}
          </div>
          <p className="mt-3 text-[13px] text-ink-3" aria-live="polite">
            {formatMoney(fragrance.spent, fragrance.currency)} spent on perfume this month
            {fragrance.monthly != null &&
              (fragrance.spent >= fragrance.monthly
                ? ", so the monthly budget is used up: no perfume picks until next month."
                : `, ${formatMoney(fragrance.monthly - fragrance.spent, fragrance.currency)} left.`)}
          </p>
        </Row>
      )}

      <Row title="What counts as a deal" hint="Alert when a wishlist price drops at least this much or reaches your target, and it fits the budget.">
        <div className="flex items-center gap-4">
          <input
            type="range"
            min={5}
            max={50}
            step={1}
            value={draft.dealDropPercent}
            onChange={(e) => set({ dealDropPercent: Number(e.target.value) })}
            aria-label="Minimum price drop for a deal"
            className="h-11 w-full accent-[var(--primary)]"
          />
          <span className="tabular w-14 shrink-0 text-right text-subheading text-ink">{draft.dealDropPercent}%</span>
        </div>
      </Row>
    </div>
  );
}
