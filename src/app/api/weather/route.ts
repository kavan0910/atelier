import { connection } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db/client";
import { json, route } from "@/lib/stylist/http";
import { WeatherUnavailableError, getWeather, searchCities, validCoords } from "@/lib/weather";

/**
 * GET /api/weather?lat=..&lon=..[&name=..] → WeatherReport for coordinates (browser geolocation or a picked city)
 * GET /api/weather?q=pune                  → { results: GeoPlace[] } city search (manual override)
 * GET /api/weather                         → report for profiles.settings.homeCity, or 404 { needsLocation: true }
 */
export const GET = route(async (req, user) => {
  await connection();
  const sp = new URL(req.url).searchParams;
  try {
    const q = sp.get("q");
    if (q != null) return json({ results: await searchCities(q) });

    const lat = Number(sp.get("lat"));
    const lon = Number(sp.get("lon"));
    if (sp.has("lat") && sp.has("lon")) {
      if (!validCoords(lat, lon)) return json({ error: "Invalid coordinates" }, 400);
      return json({ report: await getWeather(lat, lon, sp.get("name")?.slice(0, 200) || undefined) });
    }

    const home = db
      .select({ settings: schema.profiles.settings })
      .from(schema.profiles)
      .where(eq(schema.profiles.userId, user.id))
      .get()?.settings?.homeCity;
    if (!home) return json({ error: "No location", needsLocation: true }, 404);
    return json({ report: await getWeather(home.lat, home.lon, home.name) });
  } catch (e) {
    if (e instanceof WeatherUnavailableError) return json({ error: "Weather is unavailable right now." }, 502);
    throw e;
  }
});
