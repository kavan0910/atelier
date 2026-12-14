import type { z } from "zod";

/**
 * Read a JSON answer out of free text (web-search answers can't use strict structured output on every
 * provider). Tries, in order: the last ```json fenced block, then the widest {...} span. Returns null when
 * nothing parses or the value doesn't match the schema.
 */
export function parseJsonAnswer<T>(text: string, schema: z.ZodType<T>): T | null {
  const tries: string[] = [];
  const fences = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map((m) => m[1].trim());
  tries.push(...fences.reverse());
  const first = text.indexOf("{"), last = text.lastIndexOf("}");
  if (first >= 0 && last > first) tries.push(text.slice(first, last + 1));
  for (const t of tries) {
    try {
      const checked = schema.safeParse(JSON.parse(t));
      if (checked.success) return checked.data;
    } catch {
      // try the next candidate
    }
  }
  return null;
}
