"use client";
import { indianWearHelp, type IndianWearState } from "@/lib/wardrobe/indian-wear";
import { Switch } from "./field";

/** "Include Indian wear in suggestions" toggle. The help line says why it is on when owned pieces turned it on. */
export function IndianWearSetting({ state, onChange }: { state: IndianWearState; onChange: (on: boolean) => void }) {
  return (
    <div className="flex items-start gap-4">
      <Switch label="Include Indian wear in suggestions" on={state.setting} onChange={onChange} />
      <div className="min-w-0 pt-2.5">
        <p className="text-small text-ink">Include Indian wear in suggestions</p>
        <p className="mt-1 text-[13px] text-ink-3" aria-live="polite">
          {indianWearHelp(state)}
        </p>
      </div>
    </div>
  );
}
