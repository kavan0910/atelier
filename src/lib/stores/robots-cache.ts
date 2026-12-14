import "server-only";
/** robots.txt per host, fetched through the SSRF-guarded fetcher and cached for 12 hours in-process. */
import { safeFetch } from "@/lib/wardrobe/product";
import { EMPTY_RULES, isAllowed, parseRobots, type RobotsRules } from "./robots";
import { browserFetch, browserFetchEnabled, worthBrowserRetry } from "./browser-fetch";

const TTL_MS = 12 * 60 * 60 * 1000;
const g = globalThis as unknown as { __atelierRobots?: Map<string, { at: number; rules: RobotsRules | "deny" }> };

async function rulesFor(origin: string): Promise<RobotsRules | "deny"> {
  const cache = (g.__atelierRobots ??= new Map());
  const hit = cache.get(origin);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.rules;
  let rules: RobotsRules | "deny" = EMPTY_RULES;
  try {
    const r = await safeFetch(`${origin}/robots.txt`, { maxBytes: 512 * 1024, timeoutMs: 5000, accept: "text/plain,*/*;q=0.5" });
    rules = parseRobots(r.body.toString("utf8"));
  } catch (e) {
    // Some stores (Myntra) don't answer plain server requests at all: read robots.txt the way a browser would.
    let text: string | null = null;
    if (browserFetchEnabled() && worthBrowserRetry(e)) {
      try {
        const b = await browserFetch(`${origin}/robots.txt`, 10_000);
        text = b.html.replace(/<[^>]+>/g, "\n").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
      } catch {
        text = null;
      }
    }
    // RFC 9309: 4xx = no rules; 5xx / unreachable = assume disallowed for now.
    rules = text != null ? parseRobots(text) : /responded with 4\d\d/.test((e as Error).message) ? EMPTY_RULES : "deny";
  }
  cache.set(origin, { at: Date.now(), rules });
  return rules;
}

export async function robotsFor(url: string): Promise<{ allowed: boolean; crawlDelaySec: number | null }> {
  const u = new URL(url);
  const rules = await rulesFor(u.origin);
  if (rules === "deny") return { allowed: false, crawlDelaySec: null };
  return { allowed: isAllowed(rules, `${u.pathname}${u.search}`), crawlDelaySec: rules.crawlDelaySec };
}
