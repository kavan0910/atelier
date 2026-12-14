import { describe, expect, it } from "vitest";
import { buildForecastUrl, parseForecast, parseGeocode, snapshotForDate, worstCode, WeatherParseError, type OpenMeteoForecast } from "./open-meteo";
import { TtlCache } from "./cache";
import { shortConditions, wmoLabel } from "./describe";

function fixture(): OpenMeteoForecast {
  const time: string[] = [];
  for (const d of ["2026-11-28", "2026-11-29"]) for (let h = 0; h < 24; h++) time.push(`${d}T${String(h).padStart(2, "0")}:00`);
  return {
    timezone: "America/Toronto",
    current: { time: "2026-11-28T14:15", temperature_2m: 6.04, apparent_temperature: 2.96, weather_code: 3, is_day: 1, wind_speed_10m: 18.2 },
    hourly: {
      time,
      temperature_2m: time.map((_, i) => 5 - (i % 24 > 14 ? (i % 24) - 14 : 0) * 0.5),
      apparent_temperature: time.map((_, i) => 3 - (i % 24 > 14 ? (i % 24) - 14 : 0)),
      precipitation_probability: time.map((t) => (t === "2026-11-28T18:00" ? 70 : 10)),
      weather_code: time.map((t) => (t === "2026-11-28T18:00" ? 61 : 3)),
      is_day: time.map((t) => (Number(t.slice(11, 13)) >= 7 && Number(t.slice(11, 13)) < 17 ? 1 : 0)),
    },
    daily: {
      time: ["2026-11-28", "2026-11-29"],
      temperature_2m_max: [7, 9],
      temperature_2m_min: [-1, 2],
      precipitation_probability_max: [70, null],
      weather_code: [61, 2],
    },
  };
}

const place = { name: "Toronto", lat: 43.65, lon: -79.38 };

describe("open-meteo parsing", () => {
  it("builds a keyless forecast URL", () => {
    const u = new URL(buildForecastUrl(43.6532, -79.3832));
    expect(u.host).toBe("api.open-meteo.com");
    expect(u.searchParams.get("latitude")).toBe("43.653");
    expect(u.searchParams.get("timezone")).toBe("auto");
    expect(u.searchParams.get("hourly")).toContain("apparent_temperature");
  });
  it("parses current conditions and today's window", () => {
    const r = parseForecast(fixture(), place, 1);
    expect(r.today).toBe("2026-11-28");
    expect(r.current).toEqual({ tempC: 6, feelsLikeC: 3, minC: -1, maxC: 7, precipitationProb: 10, code: 3, isDay: true, windKph: 18.2 });
    expect(r.hourly[0].time).toBe("2026-11-28T14:00");
    expect(r.hourly.at(-1)!.time).toBe("2026-11-28T23:00");
    expect(r.daily[1].precipitationProb).toBe(0);
  });
  it("dresses for the cooler, wetter part of the day", () => {
    const r = parseForecast(fixture(), place);
    expect(r.forDressing.precipitationProb).toBe(70);
    expect(r.forDressing.code).toBe(61);
    expect(r.forDressing.feelsLikeC).toBeLessThanOrEqual(r.current.feelsLikeC);
  });
  it("extends a late-evening window to at least 6 hours", () => {
    const f = fixture();
    f.current!.time = "2026-11-28T22:30";
    expect(parseForecast(f, place).hourly).toHaveLength(6);
  });
  it("throws on malformed responses", () => {
    expect(() => parseForecast({}, place)).toThrow(WeatherParseError);
  });
  it("gives a snapshot for another forecast day", () => {
    const r = parseForecast(fixture(), place);
    expect(snapshotForDate(r, "2026-11-29")).toMatchObject({ minC: 2, maxC: 9, tempC: 5.5, code: 2 });
    expect(snapshotForDate(r, "2026-11-28")).toBe(r.forDressing);
    expect(snapshotForDate(r, "2030-01-01")).toBe(r.forDressing);
  });
  it("ranks precipitation above clouds", () => {
    expect(worstCode([0, 3, 61, 2])).toBe(61);
    expect(worstCode([61, 95])).toBe(95);
    expect(worstCode([1, 3])).toBe(3);
  });
  it("parses geocoding results", () => {
    expect(parseGeocode({ results: [{ name: "Pune", admin1: "Maharashtra", country: "India", latitude: 18.5, longitude: 73.8 }] })).toEqual([
      { name: "Pune, Maharashtra, India", lat: 18.5, lon: 73.8 },
    ]);
    expect(parseGeocode({})).toEqual([]);
  });
});

describe("describe", () => {
  it("labels WMO codes", () => {
    expect(wmoLabel(61)).toBe("light rain");
    expect(wmoLabel(0)).toBe("clear");
    expect(wmoLabel(1234)).toBe("mixed skies");
    expect(shortConditions({ tempC: 17.6, code: 61 })).toBe("18°, light rain");
  });
});

describe("TtlCache", () => {
  it("expires and evicts", () => {
    let t = 0;
    const c = new TtlCache<number>(2, () => t);
    c.set("a", 1, 100);
    expect(c.get("a")).toBe(1);
    t = 100;
    expect(c.get("a")).toBeUndefined();
    c.set("a", 1, 100);
    c.set("b", 2, 100);
    c.set("c", 3, 100);
    expect(c.get("a")).toBeUndefined();
    expect(c.get("c")).toBe(3);
  });
});
