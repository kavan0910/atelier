/**
 * Weather is light (docs/DESIGN.md): which colour the screen's Spotlight takes for today's weather.
 * Pure, safe on the server and the client.
 */
import type { SpotlightLight } from "./spotlight";

export type StageWeather = {
  code: number; // WMO weather code (Open-Meteo)
  isDay: boolean;
  tempC: number;
  precipitationProb: number; // 0..100
  windKph: number;
} | null;

export type WeatherKind = "clear" | "cloudy" | "fog" | "rain" | "snow" | "storm";

export function weatherKind(code: number): WeatherKind {
  if (code === 0 || code === 1) return "clear";
  if (code === 2 || code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "cloudy";
}

/** Sun → warm, overcast/fog → day, rain/storm → rain, snow → snow, after dark → evening, no weather → warm. */
export function stageLight(weather: StageWeather | undefined): SpotlightLight {
  if (!weather) return "warm";
  if (!weather.isDay) return "evening";
  const kind = weatherKind(weather.code);
  if (kind === "rain" || kind === "storm") return "rain";
  if (kind === "snow") return "snow";
  if (kind === "clear") return "warm";
  return "day";
}
