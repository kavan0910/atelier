import { forwardRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cn } from "./cn";

/**
 * Inputs. 48px tall, 16px text (no iOS zoom), control border (≥ 3:1) that turns ink on hover and focus, a soft
 * ink halo on focus. `inputClass()` gives the same look to anything (e.g. a custom combobox).
 *
 *   <Field label="Name" hint="As on the label"><Input name="name" /></Field>
 *   <Field label="Notes"><Textarea rows={3} /></Field>
 *   <Field label="Category"><Select>…</Select></Field>
 */
export function inputClass(className?: string) {
  return cn(
    "block w-full min-h-12 rounded-control border border-control bg-surface px-3.5 text-base text-ink placeholder:text-ink-3",
    "transition-[border-color,box-shadow] duration-[var(--dur-quick)] ease-[var(--ease)] hover:border-ink",
    "focus-visible:border-ink focus-visible:shadow-halo focus-visible:outline-none",
    "disabled:opacity-50 aria-invalid:border-danger",
    className,
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} {...rest} className={inputClass(className)} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} {...rest} className={inputClass(cn("py-3", className))} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, ...rest }, ref) {
  return <select ref={ref} {...rest} className={inputClass(cn("appearance-auto pr-8", className))} />;
});

/** A labelled field: HUD label above, optional hint and error (error is text, not colour alone). */
export function Field({ label, hint, error, children, className }: { label: ReactNode; hint?: ReactNode; error?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block", className)}>
      <span className="hud mb-1.5 block text-ink-2">{label}</span>
      {children}
      {hint && !error && <span className="mt-1.5 block text-[13px] text-ink-3">{hint}</span>}
      {error && <span className="mt-1.5 block text-[13px] text-danger">{error}</span>}
    </label>
  );
}
