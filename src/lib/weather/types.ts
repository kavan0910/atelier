/** Weather contracts shared by the server module, the API route and the Today client. Pure (no server-only). */
import type { RecommendationContext } from "../db/schema";

export type GeoPlace = { name: string; lat: number; lon: number };

/** Snapshot used by the stylist and stored in `looks.context.weather`. */
export type WeatherSnapshot = NonNullable<RecommendationContext["weather"]>;

export type HourlyPoint = {
  time: string; // local ISO "YYYY-MM-DDTHH:mm"
  tempC: number;
  feelsLikeC: number;
  precipitationProb: number;
  code: number;
  isDay: boolean;
};

export type DailyPoint = { date: string; minC: number; maxC: number; precipitationProb: number; code: number };

export type WeatherReport = {
  location: GeoPlace;
  timezone: string;
  /** Local date at the location, YYYY-MM-DD. */
  today: string;
  /** Raw current conditions. */
  current: WeatherSnapshot;
  /**
   * What the stylist dresses for: feels-like = the cooler of "now" and the mean of the rest of today's daytime;
   * precipitation = max over the window. Conservative so layers are suggested before they're needed.
   */
  forDressing: WeatherSnapshot;
  /** From the current hour to the end of today (at least 6 hours). */
  hourly: HourlyPoint[];
  daily: DailyPoint[];
  fetchedAt: number;
};
