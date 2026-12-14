/** Combining several web searches into one result (Shop discovery and product matching). Pure. */
import type { WebSearchResult } from "@/lib/ai/types";
import type { SearchAnswer, SearchProduct } from "./query";

/** Combine several searches into one result; redirect links (Gemini grounding) are resolved to real page URLs. */
export async function mergeResults(
  results: (WebSearchResult<SearchAnswer> | null)[],
  resolve?: (url: string) => Promise<string | null>,
): Promise<WebSearchResult<SearchAnswer>> {
  const ok = results.filter((r): r is WebSearchResult<SearchAnswer> => !!r);
  const products: SearchProduct[] = ok.flatMap((r) => r.data?.products ?? []);
  if (resolve) {
    await Promise.all(
      products.map(async (p) => {
        if (/^https:\/\/[^/]*vertexaisearch\.cloud\.google\.com\//.test(p.url)) p.url = (await resolve(p.url).catch(() => null)) ?? p.url;
      }),
    );
  }
  return {
    data: { products },
    sources: ok.flatMap((r) => r.sources),
    provider: ok[0]?.provider ?? "gemini",
    searches: ok.reduce((n, r) => n + r.searches, 0),
  };
}
