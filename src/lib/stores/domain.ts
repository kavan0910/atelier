/**
 * Store names and URLs → a domain (pure; server side because url-safety uses node:net). "Simons", "simons.ca", "https://www.simons.ca/en/men"
 * all become simons.ca. Unknown names without a dot are rejected (we never guess a domain from a word).
 */
import { UnsafeUrlError, validateProductUrl } from "@/lib/wardrobe/url-safety";

export type KnownStore = {
  name: string;
  domain: string;
  /** Budget the store's prices count against (CAD for the Canadian/global sites). */
  currency: "INR" | "CAD";
  aliases: string[];
  /** Shown as a quick-add chip. */
  suggest: boolean;
  /** Indian store: only suggested when an INR budget is set or Indian wear is on (still addable by typing). */
  indian?: boolean;
};

/**
 * Seed suggestions: Canadian and global stores first, priced in CAD (their Canadian sites). Indian stores are kept
 * so typing "Myntra" still works, and are suggested only when the owner budgets in INR or includes Indian wear.
 * Nothing is added until the owner taps one.
 */
export const KNOWN_STORES: readonly KnownStore[] = [
  { name: "Simons", domain: "simons.ca", currency: "CAD", aliases: ["simons", "la maison simons"], suggest: true },
  { name: "Aritzia", domain: "aritzia.com", currency: "CAD", aliases: ["aritzia"], suggest: true },
  { name: "Uniqlo", domain: "uniqlo.com", currency: "CAD", aliases: ["uniqlo", "uniqlo canada"], suggest: true },
  { name: "COS", domain: "cos.com", currency: "CAD", aliases: ["cos"], suggest: true },
  { name: "Zara", domain: "zara.com", currency: "CAD", aliases: ["zara"], suggest: true },
  { name: "H&M", domain: "hm.com", currency: "CAD", aliases: ["h&m", "hm", "h and m", "h & m"], suggest: true },
  { name: "SSENSE", domain: "ssense.com", currency: "CAD", aliases: ["ssense"], suggest: true },
  { name: "Roots", domain: "roots.com", currency: "CAD", aliases: ["roots"], suggest: true },
  { name: "Frank And Oak", domain: "frankandoak.com", currency: "CAD", aliases: ["frank and oak", "frank & oak", "frankandoak"], suggest: true },
  { name: "Club Monaco", domain: "clubmonaco.ca", currency: "CAD", aliases: ["club monaco", "clubmonaco"], suggest: true },
  { name: "Mark's", domain: "marks.com", currency: "CAD", aliases: ["mark's", "marks", "mark's work wearhouse"], suggest: true },
  { name: "Sporting Life", domain: "sportinglife.ca", currency: "CAD", aliases: ["sporting life", "sportinglife"], suggest: true },
  { name: "Mango", domain: "mango.com", currency: "CAD", aliases: ["mango"], suggest: false },
  { name: "Gap", domain: "gap.com", currency: "CAD", aliases: ["gap"], suggest: false },
  { name: "Old Navy", domain: "oldnavy.ca", currency: "CAD", aliases: ["old navy", "oldnavy"], suggest: false },
  { name: "Myntra", domain: "myntra.com", currency: "INR", aliases: ["myntra"], suggest: true, indian: true },
  { name: "Ajio", domain: "ajio.com", currency: "INR", aliases: ["ajio"], suggest: true, indian: true },
  { name: "Nykaa Fashion", domain: "nykaafashion.com", currency: "INR", aliases: ["nykaa fashion", "nykaafashion", "nykaa"], suggest: true, indian: true },
  { name: "Tata CLiQ", domain: "tatacliq.com", currency: "INR", aliases: ["tata cliq", "tatacliq", "cliq"], suggest: true, indian: true },
  { name: "Fabindia", domain: "fabindia.com", currency: "INR", aliases: ["fabindia", "fab india"], suggest: false, indian: true },
  { name: "Westside", domain: "westside.com", currency: "INR", aliases: ["westside"], suggest: false, indian: true },
  { name: "Snitch", domain: "snitch.co.in", currency: "INR", aliases: ["snitch"], suggest: false, indian: true },
  { name: "The Souled Store", domain: "thesouledstore.com", currency: "INR", aliases: ["the souled store", "souled store"], suggest: false, indian: true },
];

export class StoreInputError extends Error {}

/** Second-level labels used under country codes (shop.co.in → registrable part is 3 labels). */
const SECOND_LEVEL = new Set(["co", "com", "net", "org", "gov", "ac", "edu", "gen", "firm", "ind"]);

/** "www2.hm.com" → "hm.com", "shop.snitch.co.in" → "snitch.co.in". */
export function registrableDomain(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, "").split(".").filter(Boolean);
  if (parts.length <= 2) return parts.join(".");
  const n = parts.length;
  const takeThree = parts[n - 1].length === 2 && SECOND_LEVEL.has(parts[n - 2]);
  return parts.slice(takeThree ? -3 : -2).join(".");
}

const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

/** Display name for an unknown domain: "snitch.co.in" → "Snitch". */
export function nameFromDomain(domain: string): string {
  const label = domain.split(".")[0] ?? domain;
  return titleCase(label.replace(/[-_]+/g, " "));
}

/** Default budget currency: the known store's, else .in → INR, else CAD (the fallback). */
export function currencyForDomain(domain: string, fallback: "INR" | "CAD" = "CAD"): "INR" | "CAD" {
  const known = KNOWN_STORES.find((k) => k.domain === domain);
  if (known) return known.currency;
  if (domain.endsWith(".ca")) return "CAD";
  if (domain.endsWith(".in")) return "INR";
  return fallback;
}

export type NormalisedStore = { domain: string; name: string; currency: "INR" | "CAD"; known: boolean };

/**
 * Turn what the owner typed into a store. Throws StoreInputError (or UnsafeUrlError for local / private
 * addresses) with a message to show. Syntax checks only; the caller still runs the DNS check (checkUrl).
 */
export function normaliseStoreInput(raw: string, fallbackCurrency: "INR" | "CAD" = "CAD"): NormalisedStore {
  const input = raw.trim();
  if (!input) throw new StoreInputError("Type a store name or its web address.");
  if (input.length > 200) throw new StoreInputError("That is too long for a store name or address.");
  const lower = input.toLowerCase().replace(/\s+/g, " ");
  const byName = KNOWN_STORES.find((k) => k.name.toLowerCase() === lower || k.aliases.includes(lower));
  if (byName) return { domain: byName.domain, name: byName.name, currency: byName.currency, known: true };

  if (!/[.:/]/.test(input)) {
    throw new StoreInputError(`Atelier doesn't know "${input}" yet. Type its web address, like ${lower.replace(/[^a-z0-9]+/g, "") || "store"}.com.`);
  }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(input) ? input : `https://${input}`;
  const url = validateProductUrl(withScheme); // throws UnsafeUrlError for localhost, private IPs, credentials …
  if (/^\d+(\.\d+){3}$/.test(url.hostname) || url.hostname.includes(":")) throw new UnsafeUrlError("Use the store's web address, not an IP address.");
  const domain = registrableDomain(url.hostname);
  if (!domain.includes(".")) throw new StoreInputError("That doesn't look like a web address.");
  const known = KNOWN_STORES.find((k) => k.domain === domain);
  return known
    ? { domain, name: known.name, currency: known.currency, known: true }
    : { domain, name: nameFromDomain(domain), currency: currencyForDomain(domain, fallbackCurrency), known: false };
}

/** Is this URL on the store's domain (or a subdomain of it)? */
export function isOnDomain(rawUrl: string, domain: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase().replace(/\.$/, "");
    return host === domain || host.endsWith(`.${domain}`);
  } catch {
    return false;
  }
}

/**
 * Suggestion chips: known stores marked `suggest` that aren't added yet. Canadian/global first; Indian stores only
 * when `indian` (an INR budget is set or Indian wear is on), listed after the rest.
 */
export function storeSuggestions(added: readonly string[], opts: { indian?: boolean } = {}): KnownStore[] {
  const have = new Set(added);
  return KNOWN_STORES.filter((k) => k.suggest && !have.has(k.domain) && (!k.indian || opts.indian));
}
