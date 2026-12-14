import { inputClass } from "@/components/ui/input";
/** Literal dates for the appointment book: "Saturday 6 December", "Sat 6 Dec". Dates are YYYY-MM-DD, local. */
export const at = (date: string) => new Date(`${date}T12:00:00`);

export const longDate = (date: string) => at(date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
export const shortDate = (date: string) => at(date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
export const monthYear = (date: string) => at(date).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

/** "Friday 4 to Monday 7 December", or across months "Monday 30 November to Wednesday 2 December". */
export function dateRange(a: string, b: string): string {
  if (a === b) return longDate(a);
  const sameMonth = a.slice(0, 7) === b.slice(0, 7);
  const first = sameMonth ? at(a).toLocaleDateString("en-GB", { weekday: "long", day: "numeric" }) : longDate(a);
  return `${first} to ${longDate(b)}`;
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Shared field styling for Plan forms: the studio input. */
export const fieldClass = inputClass();
