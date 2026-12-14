/**
 * Minimal robots.txt support (pure). Atelier reads a handful of product pages per refresh, so it honours the
 * `User-agent: *` group (or an "atelier" group when present): longest matching Allow/Disallow rule wins, with
 * `*` and `$` wildcards as in RFC 9309.
 */
export type RobotsRules = { allow: string[]; disallow: string[]; crawlDelaySec: number | null };

export const EMPTY_RULES: RobotsRules = { allow: [], disallow: [], crawlDelaySec: null };

export function parseRobots(txt: string, agent = "atelier"): RobotsRules {
  type Group = { agents: string[]; rules: RobotsRules };
  const groups: Group[] = [];
  let cur: Group | null = null;
  let lastWasAgent = false;
  for (const rawLine of txt.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === "user-agent") {
      if (!cur || !lastWasAgent) {
        cur = { agents: [], rules: { allow: [], disallow: [], crawlDelaySec: null } };
        groups.push(cur);
      }
      cur.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === "allow" && value) cur.rules.allow.push(value);
    else if (key === "disallow" && value) cur.rules.disallow.push(value);
    else if (key === "crawl-delay") {
      const n = Number(value);
      if (Number.isFinite(n) && n >= 0) cur.rules.crawlDelaySec = n;
    }
  }
  const mine = groups.find((g) => g.agents.some((a) => a !== "*" && agent.toLowerCase().includes(a)));
  const star = groups.filter((g) => g.agents.includes("*"));
  if (mine) return mine.rules;
  if (!star.length) return EMPTY_RULES;
  return {
    allow: star.flatMap((g) => g.rules.allow),
    disallow: star.flatMap((g) => g.rules.disallow),
    crawlDelaySec: star.map((g) => g.rules.crawlDelaySec).find((d) => d != null) ?? null,
  };
}

function toRegex(pattern: string): RegExp {
  const anchored = pattern.endsWith("$");
  const body = (anchored ? pattern.slice(0, -1) : pattern).replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${body}${anchored ? "$" : ""}`);
}

/** May we fetch this path (+ query)? Longest match wins; ties go to Allow. */
export function isAllowed(rules: RobotsRules, pathAndQuery: string): boolean {
  let best: { len: number; allow: boolean } | null = null;
  const consider = (list: string[], allow: boolean) => {
    for (const p of list) {
      if (!toRegex(p).test(pathAndQuery)) continue;
      const len = p.length;
      if (!best || len > best.len || (len === best.len && allow)) best = { len, allow };
    }
  };
  consider(rules.disallow, false);
  consider(rules.allow, true);
  return best ? (best as { allow: boolean }).allow : true;
}
