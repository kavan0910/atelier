/** iCal subscription URL validation (pure). webcal:// → https://; https only; SSRF guards from url-safety. */
import { UnsafeUrlError, validateProductUrl } from "../wardrobe/url-safety";

export { UnsafeUrlError };

export function normalizeIcsUrl(raw: string): string {
  let s = raw.trim();
  if (!s) throw new UnsafeUrlError("Paste your calendar's iCal link.");
  if (s.length > 2048) throw new UnsafeUrlError("That link is too long.");
  s = s.replace(/^webcals?:\/\//i, "https://");
  if (/^http:\/\//i.test(s)) throw new UnsafeUrlError("Use the https:// (or webcal://) version of the link.");
  if (!/^https:\/\//i.test(s)) throw new UnsafeUrlError("Calendar links start with https:// or webcal://.");
  const url = validateProductUrl(s);
  if (url.protocol !== "https:") throw new UnsafeUrlError("Only https calendar links are supported.");
  url.hash = "";
  return url.toString();
}

/** Show a calendar link without its secret token: "calendar.google.com/…/basic.ics". */
export function maskIcsUrl(u: string): string {
  try {
    const url = new URL(u);
    const last = url.pathname.split("/").filter(Boolean).pop() ?? "";
    return `${url.hostname}/…/${last.length > 24 ? `${last.slice(0, 6)}…` : last}`;
  } catch {
    return "calendar link";
  }
}
