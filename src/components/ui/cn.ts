/** Tiny className joiner: `cn("a", cond && "b", undefined)` → "a b". */
export function cn(...parts: Array<string | false | null | undefined | 0>): string {
  return parts.filter(Boolean).join(" ");
}

/** "relative", unless the caller's className already positions the element (absolute, fixed, sticky). */
export const relativeUnless = (className?: string) => (/(^|\s)(absolute|fixed|sticky)(\s|$)/.test(className ?? "") ? false : "relative");
