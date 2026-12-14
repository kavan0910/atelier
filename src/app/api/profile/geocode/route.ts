import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/session";

type OMResult = { name: string; latitude: number; longitude: number; country?: string; admin1?: string };

/** City search via Open-Meteo geocoding (no key; only the typed query leaves the Mac). */
export async function GET(req: Request) {
  await requireUser();
  const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return NextResponse.json({ results: [] });
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.searchParams.set("name", q.slice(0, 100));
  url.searchParams.set("count", "6");
  url.searchParams.set("language", "en");
  url.searchParams.set("format", "json");
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error(String(r.status));
    const data = (await r.json()) as { results?: OMResult[] };
    return NextResponse.json({
      results: (data.results ?? []).map((c) => ({
        name: [c.name, c.admin1, c.country].filter(Boolean).join(", "),
        lat: c.latitude,
        lon: c.longitude,
      })),
    });
  } catch {
    return NextResponse.json({ results: [], error: "City search is unavailable right now." }, { status: 502 });
  }
}
