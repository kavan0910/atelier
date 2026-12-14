/** WMO weather-code helpers (pure; safe on the client). */

const LABELS: [number[], string][] = [
  [[0], "clear"],
  [[1], "mostly clear"],
  [[2], "partly cloudy"],
  [[3], "overcast"],
  [[45, 48], "fog"],
  [[51, 53, 55], "drizzle"],
  [[56, 57], "freezing drizzle"],
  [[61], "light rain"],
  [[63], "rain"],
  [[65], "heavy rain"],
  [[66, 67], "freezing rain"],
  [[71], "light snow"],
  [[73], "snow"],
  [[75], "heavy snow"],
  [[77], "snow grains"],
  [[80], "light showers"],
  [[81], "showers"],
  [[82], "heavy showers"],
  [[85, 86], "snow showers"],
  [[95], "thunderstorms"],
  [[96, 99], "thunderstorms with hail"],
];

export function wmoLabel(code: number): string {
  for (const [codes, label] of LABELS) if (codes.includes(code)) return label;
  return "mixed skies";
}

/** "18°, light rain" — the Today headline fragment. */
export function shortConditions(w: { tempC: number; code: number }): string {
  return `${Math.round(w.tempC)}°, ${wmoLabel(w.code)}`;
}
