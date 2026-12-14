import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";
import { Spinner } from "./spinner";

/**
 * primary   solid black by day, solid white at night: the one action that matters ("Save", "Add a piece")
 * secondary outlined (control border, ≥ 3:1): everything else
 * ghost     text only: low-emphasis actions in toolbars and lists
 * danger    outlined in the danger colour, with a word that says what is lost ("Delete piece")
 * Legacy names (kept for screens not yet redesigned): ink → secondary (filled), outline → secondary.
 */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "ink" | "outline";
export type ButtonSize = "sm" | "md" | "lg";

// Press feedback starts on pointer-down (:active) and is quick (75ms in, 150ms out). Every size is ≥ 44px tall.
const base =
  "group/btn relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-control font-medium " +
  "transition-[background-color,color,border-color,transform] duration-[var(--dur-quick)] ease-[var(--ease)] active:scale-[0.97] active:duration-75 " +
  "disabled:pointer-events-none disabled:opacity-40 aria-disabled:pointer-events-none aria-disabled:opacity-40 " +
  "focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-ink";
const variants: Record<ButtonVariant, string> = {
  primary: "bg-primary text-on-primary hover:bg-primary-hover",
  secondary: "border border-control text-ink hover:border-ink hover:bg-surface-2",
  ghost: "text-ink-2 hover:bg-surface-2 hover:text-ink",
  danger: "border border-danger text-danger hover:bg-danger/8",
  ink: "border border-line-strong bg-surface-2 text-ink hover:border-control",
  outline: "border border-control text-ink hover:border-ink hover:bg-surface-2",
};
const sizes: Record<ButtonSize, string> = {
  sm: "min-h-11 px-4 text-sm",
  md: "min-h-12 px-5 text-[15px]",
  lg: "min-h-14 px-7 text-base",
};

/** Class string for anything that should look like a button (e.g. a custom Link). */
export function buttonClass({ variant = "primary", size = "md", block, className }: { variant?: ButtonVariant; size?: ButtonSize; block?: boolean; className?: string } = {}) {
  return cn(base, variants[variant], sizes[size], block && "w-full", className);
}

type CommonProps = { variant?: ButtonVariant; size?: ButtonSize; block?: boolean; loading?: boolean; icon?: ReactNode; className?: string; children?: ReactNode };

/**
 * <Button variant="primary|secondary|ghost|danger" size="sm|md|lg" loading block icon={<PlusIcon size={18} />}>Add a piece</Button>
 * Pass `href` to render a Next <Link> instead of a <button>. All other props go to the <button>.
 * Labels: sentence case, say what happens ("Save changes", not "Submit").
 */
export function Button(props: CommonProps & ({ href: string; prefetch?: boolean } | (ButtonHTMLAttributes<HTMLButtonElement> & { href?: undefined }))) {
  const { variant, size, block, loading, icon, className, children } = props;
  const cls = buttonClass({ variant, size, block, className });
  const inner = (
    <>
      {loading ? <Spinner size={16} className={variant === "primary" || variant === undefined ? "text-on-primary [--spinner-arc:var(--on-primary)]" : ""} /> : icon}
      {children != null && <span className="relative">{children}</span>}
    </>
  );
  if (props.href !== undefined) {
    return (
      <Link href={props.href} prefetch={props.prefetch} className={cls}>
        {inner}
      </Link>
    );
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { variant: _v, size: _s, block: _b, loading: _l, icon: _i, className: _c, children: _ch, href: _h, ...rest } = props;
  return (
    <button type="button" {...rest} disabled={rest.disabled || loading} aria-busy={loading || undefined} className={cls}>
      {inner}
    </button>
  );
}
