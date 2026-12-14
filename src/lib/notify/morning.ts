/** Pure timing + copy helpers for the morning look push (unit-tested). */

/** Fire only within this many minutes after the chosen time (catches up after the Mac sleeps, never at midnight). */
export const MORNING_WINDOW_MIN = 180;

export type LocalParts = { date: string; minutes: number };

/** Local date (YYYY-MM-DD) and minutes since local midnight in an IANA timezone. Invalid tz → UTC. */
export function localParts(now: number, timezone: string): LocalParts {
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  } catch {
    fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  }
  const p = Object.fromEntries(fmt.formatToParts(new Date(now)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}

export function parseHHMM(time: string): number | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(time.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export type MorningDue = { due: boolean; localDate: string; dedupeKey: string };

/**
 * Is the morning push due now? Due when local time is in [time, time + window) and nothing was sent
 * for that local date yet (`alreadySent` is the dedupe check — the caller looks up `morning:<date>`).
 */
export function morningDue(now: number, cfg: { time: string; timezone: string }, alreadySent: (dedupeKey: string) => boolean): MorningDue {
  const { date, minutes } = localParts(now, cfg.timezone);
  const dedupeKey = `morning:${date}`;
  const target = parseHHMM(cfg.time);
  if (target == null) return { due: false, localDate: date, dedupeKey };
  const late = minutes - target;
  const inWindow = late >= 0 && late < MORNING_WINDOW_MIN;
  return { due: inWindow && !alreadySent(dedupeKey), localDate: date, dedupeKey };
}

const OCCASION_LABEL: Record<string, string> = {
  office: "office", casual: "casual", date: "date night", party: "party", celebration: "celebration", wedding: "wedding", festive: "celebration",
  gym: "gym", travel: "travel", formal: "formal", lounge: "lounge",
};

/** "Today: White oxford, grey trousers & tan loafers" (≤ 140 chars). */
export function lookSummary(names: string[]): string {
  const n = names.map((s) => s.trim()).filter(Boolean);
  if (!n.length) return "";
  const list = n.length === 1 ? n[0] : `${n.slice(0, -1).join(", ")} & ${n[n.length - 1]}`;
  return list.length > 120 ? `${list.slice(0, 117)}…` : list;
}

export function morningCopy(input: { names: string[]; occasion: string; tempC?: number; eventTitle?: string | null }): { title: string; body: string } {
  const summary = lookSummary(input.names);
  const occ = OCCASION_LABEL[input.occasion] ?? input.occasion;
  const bits = [input.eventTitle ? `For ${input.eventTitle}` : `Dressed for ${occ}`, input.tempC != null ? `${Math.round(input.tempC)}°` : null].filter(Boolean);
  if (!summary) return { title: "Today's look", body: `${bits.join(" · ")}. Open Atelier to pick something. A few pieces need a wash.` };
  return { title: `Today: ${summary}`, body: `${bits.join(" · ")}. Two more options inside.` };
}
