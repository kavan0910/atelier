/**
 * Deterministic occasion inference for calendar events (pure, unit-tested).
 * Keyword rules first; anything they can't place is returned as `null` so the caller can batch it
 * through the AI classifier, and finally `fallbackOccasion` decides.
 */
import { OCCASION_KEYS, type OccasionKey } from "../stylist/rules";

export { OCCASION_KEYS, type OccasionKey };

export type OccasionInput = {
  title: string;
  location?: string | null;
  /** Number of other people on the invite (0 = just you / unknown). */
  attendeeCount?: number;
  allDay?: boolean;
  /** Epoch ms of the start (used by the fallback only). */
  startsAt?: number;
};

type Rule = { re: RegExp; occasion: OccasionKey | ((e: OccasionInput) => OccasionKey) };

/** Dinner for two reads as a date; a table of friends reads as a party. */
const dinnerKind = (e: OccasionInput): OccasionKey => ((e.attendeeCount ?? 0) <= 1 ? "date" : "party");

/** Order matters: the first match wins (weddings beat "dinner", flights beat "meeting"…). */
const RULES: Rule[] = [
  { re: /\b(wedding|sangeet|sangit|mehe?n?di|mehndi|haldi|reception|baraat|shaadi|shadi|nikah|walima|engagement|roka|tilak|cocktail night)\b/i, occasion: "wedding" },
  { re: /\b(diwali|deepavali|eid|holi|navratri|garba|dandiya|puja|pooja|durga|ganesh|ganpati|rakhi|raksha bandhan|onam|pongal|lohri|karva ?chauth|gurpurab|christmas|hanukkah|thanksgiving|new year'?s? eve|festival|festive|celebration|bhai dooj|janmashtami|baisakhi|vaisakhi|ugadi)\b/i, occasion: "celebration" },
  { re: /\b(flight|fly(ing)? to|airport|boarding|departure|layover|train to|road ?trip|travel|drive to|bus to)\b|✈/i, occasion: "travel" },
  { re: /\b(gym|workout|work out|run|running|jog|yoga|pilates|crossfit|spin|cycling|swim|swimming|hike|hiking|tennis|badminton|squash|cricket|football|soccer|basketball|climbing|bouldering|training session|pt session|bootcamp|5k|10k|marathon)\b/i, occasion: "gym" },
  { re: /\b(black[- ]?tie|gala|ball|award(s)?|ceremony|opera|convocation|graduation|formal)\b/i, occasion: "formal" },
  { re: /\b(date night|date with|anniversary|romantic|valentine)\b/i, occasion: "date" },
  { re: /\b(party|birthday|bday|drinks|cocktails?|club(bing)?|night ?out|concert|gig|housewarming|happy hour|bachelor(ette)?|rave|festival night)\b/i, occasion: "party" },
  { re: /\b(dinner|supper)\b/i, occasion: dinnerKind },
  {
    re: /\b(stand-?up|standup|1:1|1-1|one[- ]on[- ]one|1on1|sync|scrum|sprint|retro|retrospective|planning|demo|meeting|mtg|client|interview|offsite|all-?hands|town ?hall|workshop|conference|presentation|pitch|review|board|office|work|onboarding|kick-?off|webinar|okr|qbr|deadline|lunch with team|team lunch|call with|catch-?up with)\b/i,
    occasion: "office",
  },
  { re: /\b(wfh|work from home|lazy|chill|rest day|spa|sleep ?in|home day|movie night in)\b/i, occasion: "lounge" },
  { re: /\b(brunch|lunch|coffee|errands?|groceries|shopping|market|movie|cinema|museum|gallery|picnic|park|walk|beach|zoo|bbq|barbecue|playdate|haircut|dentist|doctor|appointment)\b/i, occasion: "casual" },
];

/** Keyword rules. `null` = unknown (send to AI, then fallback). */
export function inferOccasionByRules(e: OccasionInput): OccasionKey | null {
  const hay = `${e.title} ${e.location ?? ""}`;
  for (const r of RULES) {
    if (r.re.test(hay)) return typeof r.occasion === "function" ? r.occasion(e) : r.occasion;
  }
  return null;
}

/**
 * Last resort when neither rules nor AI placed the event: weekday working-hours events with other
 * people read as office, everything else as casual.
 */
export function fallbackOccasion(e: OccasionInput): OccasionKey {
  if (!e.allDay && e.startsAt != null && (e.attendeeCount ?? 0) > 0) {
    const d = new Date(e.startsAt);
    const day = d.getDay();
    const hr = d.getHours();
    if (day >= 1 && day <= 5 && hr >= 8 && hr < 18) return "office";
  }
  return "casual";
}

export function isOccasionKey(s: unknown): s is OccasionKey {
  return typeof s === "string" && (OCCASION_KEYS as readonly string[]).includes(s);
}

/** Stored occasion → current key ("festive" saved before the rename reads as "celebration"). Unknown → null. */
export function canonicalOccasion(s: unknown): OccasionKey | null {
  if (isOccasionKey(s)) return s;
  return s === "festive" ? "celebration" : null;
}

/** Events that don't change what you wear (reminders, OOO blocks, birthdays of others…) — still listed, but never "primary". */
const NOISE_RE = /\b(reminder|out of office|ooo|busy|hold|tentative|focus time|block|pay|bill|due|birthday reminder)\b/i;
export function isNoiseEvent(title: string): boolean {
  return NOISE_RE.test(title);
}
