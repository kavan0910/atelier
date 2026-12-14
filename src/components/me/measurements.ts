import type { Measurements } from "@/lib/db/schema";

export type MeasureKey = keyof Measurements;
export type MeasureField = { key: MeasureKey; label: string; kind: "length" | "height" | "weight"; how: string; min: number; max: number };

export const MEASURE_FIELDS: MeasureField[] = [
  { key: "heightCm", label: "Height", kind: "height", min: 90, max: 250, how: "Stand barefoot against a wall, heels together. Mark the top of your head with a book held level, then measure floor to mark." },
  { key: "weightKg", label: "Weight", kind: "weight", min: 25, max: 300, how: "Morning, before breakfast, on a flat hard floor." },
  { key: "chestCm", label: "Chest / bust", kind: "length", min: 50, max: 200, how: "Around the fullest part of the chest, under the arms, tape level across the back. Breathe normally." },
  { key: "waistCm", label: "Waist", kind: "length", min: 40, max: 200, how: "Around your natural waist, the narrowest point, usually just above the navel. Don't suck in." },
  { key: "hipsCm", label: "Hips", kind: "length", min: 50, max: 200, how: "Feet together, around the fullest part of the hips and seat." },
  { key: "shoulderCm", label: "Shoulders", kind: "length", min: 25, max: 80, how: "Across the back, from the tip of one shoulder bone to the other." },
  { key: "inseamCm", label: "Inseam", kind: "length", min: 40, max: 120, how: "From the crotch straight down the inside of the leg to the ankle bone." },
  { key: "armCm", label: "Arm", kind: "length", min: 35, max: 100, how: "Arm relaxed and slightly bent: shoulder tip, over the elbow, to the wrist bone." },
  { key: "neckCm", label: "Neck", kind: "length", min: 25, max: 60, how: "Around the base of the neck where a collar sits, one finger under the tape." },
  { key: "thighCm", label: "Thigh", kind: "length", min: 30, max: 100, how: "Around the fullest part of one thigh, just below the crotch." },
];

export type UnitSystem = "metric" | "imperial";
export const CM_PER_IN = 2.54;
export const KG_PER_LB = 0.45359237;

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Display value(s) for a stored metric value. */
export function toDisplay(field: MeasureField, cmOrKg: number | undefined, units: UnitSystem): string {
  if (cmOrKg == null) return "";
  if (units === "metric") return String(round1(cmOrKg));
  if (field.kind === "weight") return String(Math.round(cmOrKg / KG_PER_LB));
  return String(round1(cmOrKg / CM_PER_IN));
}

export function fromDisplay(field: MeasureField, raw: string, units: UnitSystem): number | undefined {
  const n = Number(raw.replace(",", "."));
  if (!raw.trim() || !Number.isFinite(n) || n <= 0) return undefined;
  const metric = units === "metric" ? n : field.kind === "weight" ? n * KG_PER_LB : n * CM_PER_IN;
  const v = round1(metric);
  return v >= field.min && v <= field.max ? v : undefined;
}

export function heightFeetInches(cm: number | undefined): { ft: string; inch: string } {
  if (cm == null) return { ft: "", inch: "" };
  const total = cm / CM_PER_IN;
  let ft = Math.floor(total / 12);
  let inch = Math.round(total - ft * 12);
  if (inch === 12) {
    ft++;
    inch = 0;
  }
  return { ft: String(ft), inch: String(inch) };
}

export function unitLabel(field: MeasureField, units: UnitSystem) {
  if (field.kind === "weight") return units === "metric" ? "kg" : "lb";
  return units === "metric" ? "cm" : "in";
}
